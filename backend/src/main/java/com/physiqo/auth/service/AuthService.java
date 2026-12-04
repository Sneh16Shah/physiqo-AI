package com.physiqo.auth.service;

import com.physiqo.auth.dto.*;
import com.physiqo.common.exception.AuthenticationException;
import com.physiqo.common.exception.BusinessRuleException;
import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.security.JwtTokenProvider;
import com.physiqo.user.entity.User;
import com.physiqo.user.entity.UserProfile;
import com.physiqo.user.repository.UserProfileRepository;
import com.physiqo.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    private final UserRepository userRepository;
    private final UserProfileRepository userProfileRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider tokenProvider;
    private final StringRedisTemplate redisTemplate;
    private final Environment environment;

    @Value("${app.auth.require-email-verification:false}")
    private boolean requireEmailVerification;

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    // Fallback storage if Redis connection is unavailable
    private final Map<String, String> inMemoryRefreshTokens = new ConcurrentHashMap<>();
    private final Map<String, Set<String>> inMemoryUserTokens = new ConcurrentHashMap<>();
    private final Map<String, String> inMemoryResetTokens = new ConcurrentHashMap<>();
    private final Map<String, String> inMemoryVerifyTokens = new ConcurrentHashMap<>();
    private final Map<String, Integer> inMemoryLoginFailures = new ConcurrentHashMap<>();
    private final Map<String, Long> inMemoryLoginLockoutUntil = new ConcurrentHashMap<>();

    private static final String REFRESH_TOKEN_KEY_PREFIX = "refresh_token:";
    private static final String USER_TOKENS_KEY_PREFIX = "user_refresh_tokens:";
    private static final String PWD_RESET_KEY_PREFIX = "pwd_reset:";
    private static final String EMAIL_VERIFY_KEY_PREFIX = "email_verify:";
    private static final String LOGIN_FAIL_KEY_PREFIX = "login_fail:";
    private static final String LOGIN_LOCK_KEY_PREFIX = "login_lock:";

    private static final long REFRESH_TOKEN_EXPIRATION_DAYS = 7;
    private static final int MAX_FAILED_LOGIN_ATTEMPTS = 5;
    private static final Duration LOCKOUT_DURATION = Duration.ofMinutes(15);
    private static final Duration RESET_TOKEN_TTL = Duration.ofMinutes(30);
    private static final Duration VERIFY_TOKEN_TTL = Duration.ofHours(24);

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        String email = request.getEmail().toLowerCase().trim();

        if (userRepository.existsByEmail(email)) {
            throw new BusinessRuleException(ErrorCode.AUTH_EMAIL_EXISTS, "Email address is already registered");
        }

        User user = User.builder()
                .email(email)
                .passwordHash(passwordEncoder.encode(request.getPassword()))
                .role("USER")
                .enabled(true)
                .emailVerified(false)
                .build();

        User savedUser = userRepository.save(user);

        UserProfile profile = UserProfile.builder()
                .userId(savedUser.getId())
                .displayName(request.getName())
                .unitPreference("METRIC")
                .timezone("UTC")
                .build();

        userProfileRepository.save(profile);

        return AuthResponse.builder()
                .id(savedUser.getId())
                .email(savedUser.getEmail())
                .role(savedUser.getRole())
                .emailVerified(savedUser.isEmailVerified())
                .createdAt(savedUser.getCreatedAt())
                .build();
    }

    public AuthResponse login(LoginRequest request) {
        String email = request.getEmail().toLowerCase().trim();

        if (isAccountLocked(email)) {
            throw new AuthenticationException(
                    ErrorCode.LOGIN_LOCKED,
                    "Too many failed login attempts. Please wait 15 minutes and try again."
            );
        }

        User user = userRepository.findByEmail(email).orElse(null);
        if (user == null || !passwordEncoder.matches(request.getPassword(), user.getPasswordHash())) {
            int failures = recordLoginFailure(email);
            if (failures >= MAX_FAILED_LOGIN_ATTEMPTS) {
                throw new AuthenticationException(
                        ErrorCode.LOGIN_LOCKED,
                        "Too many failed login attempts. Account temporarily locked for 15 minutes."
                );
            }
            throw new AuthenticationException(ErrorCode.AUTH_INVALID_CREDENTIALS, "Invalid email or password");
        }

        if (user.getDeletedAt() != null || !user.isEnabled()) {
            throw new AuthenticationException(ErrorCode.AUTH_ACCOUNT_DISABLED, "Account is disabled");
        }

        if (requireEmailVerification && !user.isEmailVerified()) {
            throw new AuthenticationException(ErrorCode.AUTH_ACCOUNT_DISABLED, "Please verify your email address before signing in");
        }

        clearLoginFailures(email);

        String accessToken = tokenProvider.generateToken(user.getId(), user.getEmail(), user.getRole());
        String refreshToken = generateSecureToken();

        storeRefreshToken(refreshToken, user.getId().toString());

        return AuthResponse.builder()
                .id(user.getId())
                .email(user.getEmail())
                .role(user.getRole())
                .emailVerified(user.isEmailVerified())
                .accessToken(accessToken)
                .refreshToken(refreshToken)
                .expiresIn(900L)
                .build();
    }

    public AuthResponse refresh(String refreshToken) {
        if (refreshToken == null || refreshToken.isBlank()) {
            throw new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "Invalid or missing refresh token");
        }

        String tokenHash = sha256Hex(refreshToken);
        String userIdStr = getUserIdFromRefreshHash(tokenHash);

        if (userIdStr == null) {
            throw new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "Invalid or expired refresh token");
        }

        UUID userId = UUID.fromString(userIdStr);
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "User not found"));

        if (user.getDeletedAt() != null || !user.isEnabled()) {
            deleteRefreshHash(tokenHash, userIdStr);
            throw new AuthenticationException(ErrorCode.AUTH_ACCOUNT_DISABLED, "Account is disabled");
        }

        // Token rotation: invalidate old refresh token, issue new one
        deleteRefreshHash(tokenHash, userIdStr);

        String newAccessToken = tokenProvider.generateToken(user.getId(), user.getEmail(), user.getRole());
        String newRefreshToken = generateSecureToken();

        storeRefreshToken(newRefreshToken, user.getId().toString());

        return AuthResponse.builder()
                .id(user.getId())
                .email(user.getEmail())
                .role(user.getRole())
                .emailVerified(user.isEmailVerified())
                .accessToken(newAccessToken)
                .refreshToken(newRefreshToken)
                .expiresIn(900L)
                .build();
    }

    public void logout(String refreshToken) {
        if (refreshToken != null && !refreshToken.isBlank()) {
            String tokenHash = sha256Hex(refreshToken);
            String userIdStr = getUserIdFromRefreshHash(tokenHash);
            deleteRefreshHash(tokenHash, userIdStr);
        }
    }

    @Transactional
    public void changePassword(UUID userId, ChangePasswordRequest request) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AuthenticationException(ErrorCode.AUTH_INVALID_CREDENTIALS, "User not found"));

        if (!passwordEncoder.matches(request.getCurrentPassword(), user.getPasswordHash())) {
            throw new AuthenticationException(ErrorCode.AUTH_INVALID_CREDENTIALS, "Current password does not match");
        }

        user.setPasswordHash(passwordEncoder.encode(request.getNewPassword()));
        userRepository.save(user);
        revokeAllUserRefreshTokens(userId.toString());
    }

    public void requestPasswordReset(String rawEmail) {
        String email = rawEmail.toLowerCase().trim();
        userRepository.findByEmail(email).ifPresent(user -> {
            if (user.getDeletedAt() == null && user.isEnabled()) {
                String token = generateSecureToken();
                String tokenHash = sha256Hex(token);
                storeExpiringToken(PWD_RESET_KEY_PREFIX, inMemoryResetTokens, tokenHash, user.getId().toString(), RESET_TOKEN_TTL);
                if (environment.acceptsProfiles(Profiles.of("dev"))) {
                    log.info("[DEV ONLY] Password reset token for {}: {}", email, token);
                } else {
                    log.info("Password reset token issued for user {}", user.getId());
                }
            }
        });
    }

    @Transactional
    public void resetPassword(ResetPasswordRequest request) {
        String tokenHash = sha256Hex(request.getToken().trim());
        String userIdStr = consumeExpiringToken(PWD_RESET_KEY_PREFIX, inMemoryResetTokens, tokenHash);
        if (userIdStr == null) {
            throw new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "Invalid or expired password reset token");
        }

        UUID userId = UUID.fromString(userIdStr);
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "User not found"));

        if (user.getDeletedAt() != null || !user.isEnabled()) {
            throw new AuthenticationException(ErrorCode.AUTH_ACCOUNT_DISABLED, "Account is disabled");
        }

        user.setPasswordHash(passwordEncoder.encode(request.getNewPassword()));
        userRepository.save(user);
        clearLoginFailures(user.getEmail());
        revokeAllUserRefreshTokens(userIdStr);
    }

    public void requestEmailVerification(UUID userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "User not found"));
        if (user.isEmailVerified()) {
            return;
        }
        String token = generateSecureToken();
        String tokenHash = sha256Hex(token);
        storeExpiringToken(EMAIL_VERIFY_KEY_PREFIX, inMemoryVerifyTokens, tokenHash, user.getId().toString(), VERIFY_TOKEN_TTL);
        if (environment.acceptsProfiles(Profiles.of("dev"))) {
            log.info("[DEV ONLY] Email verification token for {}: {}", user.getEmail(), token);
        } else {
            log.info("Email verification token issued for user {}", user.getId());
        }
    }

    @Transactional
    public void verifyEmail(String rawToken) {
        String tokenHash = sha256Hex(rawToken.trim());
        String userIdStr = consumeExpiringToken(EMAIL_VERIFY_KEY_PREFIX, inMemoryVerifyTokens, tokenHash);
        if (userIdStr == null) {
            throw new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "Invalid or expired email verification token");
        }

        UUID userId = UUID.fromString(userIdStr);
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "User not found"));

        user.setEmailVerified(true);
        userRepository.save(user);
    }

    @Transactional(readOnly = true)
    public AuthResponse getCurrentUserStatus(UUID userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AuthenticationException(ErrorCode.AUTH_TOKEN_INVALID, "User not found"));

        return AuthResponse.builder()
                .id(user.getId())
                .email(user.getEmail())
                .role(user.getRole())
                .emailVerified(user.isEmailVerified())
                .createdAt(user.getCreatedAt())
                .build();
    }

    // ── Token & Lockout Helpers ────────────────────────────────────────────────

    private void storeRefreshToken(String rawToken, String userId) {
        String hash = sha256Hex(rawToken);
        try {
            redisTemplate.opsForValue().set(
                    REFRESH_TOKEN_KEY_PREFIX + hash,
                    userId,
                    Duration.ofDays(REFRESH_TOKEN_EXPIRATION_DAYS)
            );
            redisTemplate.opsForSet().add(USER_TOKENS_KEY_PREFIX + userId, hash);
            redisTemplate.expire(USER_TOKENS_KEY_PREFIX + userId, Duration.ofDays(REFRESH_TOKEN_EXPIRATION_DAYS));
        } catch (Exception ex) {
            log.warn("Redis unavailable, storing refresh token in memory fallback: {}", ex.getMessage());
            inMemoryRefreshTokens.put(hash, userId);
            inMemoryUserTokens.computeIfAbsent(userId, k -> ConcurrentHashMap.newKeySet()).add(hash);
        }
    }

    private String getUserIdFromRefreshHash(String tokenHash) {
        try {
            String userId = redisTemplate.opsForValue().get(REFRESH_TOKEN_KEY_PREFIX + tokenHash);
            if (userId != null) {
                return userId;
            }
        } catch (Exception ex) {
            log.warn("Redis unavailable, fetching refresh token from memory fallback: {}", ex.getMessage());
        }
        return inMemoryRefreshTokens.get(tokenHash);
    }

    private void deleteRefreshHash(String tokenHash, String userId) {
        try {
            redisTemplate.delete(REFRESH_TOKEN_KEY_PREFIX + tokenHash);
            if (userId != null) {
                redisTemplate.opsForSet().remove(USER_TOKENS_KEY_PREFIX + userId, tokenHash);
            }
        } catch (Exception ex) {
            log.warn("Redis unavailable during token deletion: {}", ex.getMessage());
        }
        inMemoryRefreshTokens.remove(tokenHash);
        if (userId != null) {
            Set<String> set = inMemoryUserTokens.get(userId);
            if (set != null) set.remove(tokenHash);
        }
    }

    private void revokeAllUserRefreshTokens(String userId) {
        try {
            String userSetKey = USER_TOKENS_KEY_PREFIX + userId;
            Set<String> hashes = redisTemplate.opsForSet().members(userSetKey);
            if (hashes != null) {
                for (String h : hashes) {
                    redisTemplate.delete(REFRESH_TOKEN_KEY_PREFIX + h);
                }
            }
            redisTemplate.delete(userSetKey);
        } catch (Exception ex) {
            log.warn("Redis unavailable during full token revocation: {}", ex.getMessage());
        }

        Set<String> memHashes = inMemoryUserTokens.remove(userId);
        if (memHashes != null) {
            for (String h : memHashes) {
                inMemoryRefreshTokens.remove(h);
            }
        }
    }

    private boolean isAccountLocked(String email) {
        try {
            Boolean locked = redisTemplate.hasKey(LOGIN_LOCK_KEY_PREFIX + email);
            if (Boolean.TRUE.equals(locked)) {
                return true;
            }
        } catch (Exception ignored) {
        }
        Long until = inMemoryLoginLockoutUntil.get(email);
        if (until != null && until > System.currentTimeMillis()) {
            return true;
        }
        if (until != null) {
            inMemoryLoginLockoutUntil.remove(email);
        }
        return false;
    }

    private int recordLoginFailure(String email) {
        try {
            String failKey = LOGIN_FAIL_KEY_PREFIX + email;
            Long count = redisTemplate.opsForValue().increment(failKey);
            if (count != null && count == 1) {
                redisTemplate.expire(failKey, LOCKOUT_DURATION);
            }
            int current = count != null ? count.intValue() : 1;
            if (current >= MAX_FAILED_LOGIN_ATTEMPTS) {
                redisTemplate.opsForValue().set(LOGIN_LOCK_KEY_PREFIX + email, "1", LOCKOUT_DURATION);
            }
            return current;
        } catch (Exception ignored) {
            int current = inMemoryLoginFailures.merge(email, 1, Integer::sum);
            if (current >= MAX_FAILED_LOGIN_ATTEMPTS) {
                inMemoryLoginLockoutUntil.put(email, System.currentTimeMillis() + LOCKOUT_DURATION.toMillis());
            }
            return current;
        }
    }

    private void clearLoginFailures(String email) {
        try {
            redisTemplate.delete(LOGIN_FAIL_KEY_PREFIX + email);
            redisTemplate.delete(LOGIN_LOCK_KEY_PREFIX + email);
        } catch (Exception ignored) {
        }
        inMemoryLoginFailures.remove(email);
        inMemoryLoginLockoutUntil.remove(email);
    }

    private void storeExpiringToken(String prefix, Map<String, String> fallback, String hash, String userId, Duration ttl) {
        try {
            redisTemplate.opsForValue().set(prefix + hash, userId, ttl);
        } catch (Exception ex) {
            fallback.put(hash, userId);
        }
    }

    private String consumeExpiringToken(String prefix, Map<String, String> fallback, String hash) {
        try {
            String val = redisTemplate.opsForValue().getAndDelete(prefix + hash);
            if (val != null) return val;
        } catch (Exception ignored) {
        }
        return fallback.remove(hash);
    }

    private String generateSecureToken() {
        byte[] bytes = new byte[32];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private String sha256Hex(String value) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
