package com.physiqo.common.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ErrorResponse;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Redis-backed sliding/fixed-window rate limiter matching docs/SECURITY.md §3.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class RateLimitFilter extends OncePerRequestFilter {

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;

    private record MemoryBucket(AtomicInteger count, long resetAtMs) {}
    private final Map<String, MemoryBucket> fallbackBuckets = new ConcurrentHashMap<>();

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {

        String path = request.getRequestURI();
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())
                || path.startsWith("/actuator/health")) {
            filterChain.doFilter(request, response);
            return;
        }

        Rule rule = resolveRule(path);
        String subject = resolveSubject(request, path.startsWith("/api/v1/auth/"));
        String key = "rate_limit:" + rule.bucketName + ":" + subject;

        CheckResult result = incrementAndCheck(key, rule.limit, rule.windowSeconds);
        response.setHeader("X-RateLimit-Limit", String.valueOf(rule.limit));
        response.setHeader("X-RateLimit-Remaining", String.valueOf(Math.max(0, rule.limit - result.currentCount)));

        if (!result.allowed) {
            log.warn("Rate limit exceeded for bucket={} subject={} path={}", rule.bucketName, subject, path);
            response.setStatus(429);
            response.setHeader("Retry-After", String.valueOf(Math.max(1, result.retryAfterSeconds)));
            response.setContentType("application/json");

            ErrorResponse body = ErrorResponse.builder()
                    .status(429)
                    .error(ErrorCode.RATE_LIMIT_EXCEEDED.name())
                    .message("Too many requests. Please slow down and try again shortly.")
                    .timestamp(Instant.now())
                    .path(path)
                    .build();
            response.getWriter().write(objectMapper.writeValueAsString(body));
            return;
        }

        filterChain.doFilter(request, response);
    }

    private Rule resolveRule(String path) {
        if (path.startsWith("/api/v1/auth/login")
                || path.startsWith("/api/v1/auth/register")
                || path.startsWith("/api/v1/auth/forgot-password")
                || path.startsWith("/api/v1/auth/reset-password")
                || path.startsWith("/api/v1/auth/verify-email")) {
            return new Rule("auth", 10, 60);
        }
        if (path.startsWith("/api/v1/ai/")
                || path.equals("/api/v1/body-composition/reports/upload")) {
            return new Rule("ai", 20, 3600);
        }
        if (path.equals("/api/v1/files/upload")
                || path.equals("/api/v1/profile/avatar")) {
            return new Rule("upload", 30, 3600);
        }
        return new Rule("general", 100, 60);
    }

    private String resolveSubject(HttpServletRequest request, boolean forceIp) {
        if (!forceIp) {
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && auth.getPrincipal() instanceof UserPrincipal principal) {
                return "user:" + principal.getId();
            }
        }
        String forwardedFor = request.getHeader("X-Forwarded-For");
        if (forwardedFor != null && !forwardedFor.isBlank()) {
            return "ip:" + forwardedFor.split(",")[0].trim();
        }
        return "ip:" + request.getRemoteAddr();
    }

    private CheckResult incrementAndCheck(String key, int limit, int windowSeconds) {
        try {
            Long count = redisTemplate.opsForValue().increment(key);
            if (count != null) {
                if (count == 1L) {
                    redisTemplate.expire(key, Duration.ofSeconds(windowSeconds));
                }
                Long ttl = redisTemplate.getExpire(key);
                long retryAfter = (ttl != null && ttl > 0) ? ttl : windowSeconds;
                return new CheckResult(count <= limit, count.intValue(), retryAfter);
            }
        } catch (Exception ex) {
            log.debug("Redis unavailable for rate limiting, using in-memory bucket: {}", ex.getMessage());
        }

        long now = System.currentTimeMillis();
        MemoryBucket bucket = fallbackBuckets.compute(key, (k, existing) -> {
            if (existing == null || now >= existing.resetAtMs) {
                return new MemoryBucket(new AtomicInteger(1), now + windowSeconds * 1000L);
            }
            existing.count.incrementAndGet();
            return existing;
        });
        int current = bucket.count.get();
        long retryAfter = Math.max(1, (bucket.resetAtMs - now) / 1000L);
        return new CheckResult(current <= limit, current, retryAfter);
    }

    private record Rule(String bucketName, int limit, int windowSeconds) {}
    private record CheckResult(boolean allowed, int currentCount, long retryAfterSeconds) {}
}
