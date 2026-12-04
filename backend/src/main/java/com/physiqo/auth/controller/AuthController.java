package com.physiqo.auth.controller;

import com.physiqo.auth.dto.*;
import com.physiqo.auth.service.AuthService;
import com.physiqo.common.security.CurrentUser;
import com.physiqo.common.security.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
public class AuthController {

    private static final String REFRESH_COOKIE_NAME = "physiqo_refresh_token";
    private final AuthService authService;

    @Value("${app.auth.cookie-secure:false}")
    private boolean cookieSecure;

    @PostMapping("/register")
    public ResponseEntity<AuthResponse> register(@Valid @RequestBody RegisterRequest request) {
        AuthResponse response = authService.register(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(
            @Valid @RequestBody LoginRequest request,
            @RequestHeader(value = "X-Client-Type", required = false) String clientType,
            HttpServletRequest httpRequest) {
        AuthResponse response = authService.login(request);
        ResponseCookie cookie = buildRefreshCookie(response.getRefreshToken(), Duration.ofDays(7), httpRequest);
        if (!"mobile".equalsIgnoreCase(clientType)) {
            response.setRefreshToken(null);
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(response);
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthResponse> refresh(
            @CookieValue(name = REFRESH_COOKIE_NAME, required = false) String cookieRefreshToken,
            @RequestBody(required = false) RefreshRequest request,
            @RequestHeader(value = "X-Client-Type", required = false) String clientType,
            HttpServletRequest httpRequest) {
        String effectiveToken = (cookieRefreshToken != null && !cookieRefreshToken.isBlank())
                ? cookieRefreshToken
                : (request != null ? request.getRefreshToken() : null);

        AuthResponse response = authService.refresh(effectiveToken);
        ResponseCookie cookie = buildRefreshCookie(response.getRefreshToken(), Duration.ofDays(7), httpRequest);
        if (!"mobile".equalsIgnoreCase(clientType)) {
            response.setRefreshToken(null);
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(response);
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
            @CookieValue(name = REFRESH_COOKIE_NAME, required = false) String cookieRefreshToken,
            @RequestBody(required = false) RefreshRequest request,
            HttpServletRequest httpRequest) {
        String effectiveToken = (cookieRefreshToken != null && !cookieRefreshToken.isBlank())
                ? cookieRefreshToken
                : (request != null ? request.getRefreshToken() : null);

        authService.logout(effectiveToken);
        ResponseCookie clearCookie = buildRefreshCookie("", Duration.ZERO, httpRequest);
        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, clearCookie.toString())
                .build();
    }

    @GetMapping("/me")
    public ResponseEntity<AuthResponse> getCurrentUserStatus(@CurrentUser UserPrincipal currentUser) {
        return ResponseEntity.ok(authService.getCurrentUserStatus(currentUser.getId()));
    }

    @PostMapping("/change-password")
    public ResponseEntity<Void> changePassword(
            @CurrentUser UserPrincipal currentUser,
            @Valid @RequestBody ChangePasswordRequest request,
            HttpServletRequest httpRequest) {
        authService.changePassword(currentUser.getId(), request);
        ResponseCookie clearCookie = buildRefreshCookie("", Duration.ZERO, httpRequest);
        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, clearCookie.toString())
                .build();
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<Map<String, String>> forgotPassword(@Valid @RequestBody ForgotPasswordRequest request) {
        authService.requestPasswordReset(request.getEmail());
        return ResponseEntity.ok(Map.of(
                "message",
                "If an account exists for that email, a password reset instruction has been issued."
        ));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<Void> resetPassword(@Valid @RequestBody ResetPasswordRequest request) {
        authService.resetPassword(request);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/verify-email/request")
    public ResponseEntity<Map<String, String>> requestEmailVerification(@CurrentUser UserPrincipal currentUser) {
        authService.requestEmailVerification(currentUser.getId());
        return ResponseEntity.ok(Map.of("message", "Verification token issued."));
    }

    @PostMapping("/verify-email/confirm")
    public ResponseEntity<Map<String, String>> confirmEmailVerification(@Valid @RequestBody VerifyEmailRequest request) {
        authService.verifyEmail(request.getToken());
        return ResponseEntity.ok(Map.of("message", "Email address verified successfully."));
    }

    private ResponseCookie buildRefreshCookie(String value, Duration maxAge, HttpServletRequest request) {
        boolean isHttps = cookieSecure
                || request.isSecure()
                || "https".equalsIgnoreCase(request.getHeader("X-Forwarded-Proto"));
        return ResponseCookie.from(REFRESH_COOKIE_NAME, value != null ? value : "")
                .httpOnly(true)
                .secure(isHttps)
                .sameSite("Lax")
                .path("/api/v1/auth")
                .maxAge(maxAge)
                .build();
    }
}
