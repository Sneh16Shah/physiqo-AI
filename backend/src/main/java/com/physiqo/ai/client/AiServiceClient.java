package com.physiqo.ai.client;

import com.physiqo.common.exception.AiServiceException;
import com.physiqo.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.MediaType;
import org.springframework.http.client.MultipartBodyBuilder;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

@Slf4j
@Component
public class AiServiceClient {

    private final RestClient restClient;
    private final String serviceKey;

    public AiServiceClient(
            RestClient.Builder restClientBuilder,
            @Value("${physiqo.ai.base-url:${AI_SERVICE_URL:http://ai-service:8000}}") String baseUrl,
            @Value("${physiqo.ai.service-key:${AI_SERVICE_KEY:dev-service-key}}") String serviceKey) {
        String cleanBaseUrl = baseUrl.trim();
        if (!cleanBaseUrl.startsWith("http://") && !cleanBaseUrl.startsWith("https://")) {
            cleanBaseUrl = (cleanBaseUrl.endsWith(".onrender.com") ? "https://" : "http://") + cleanBaseUrl;
        }
        cleanBaseUrl = cleanBaseUrl.endsWith("/api/v1") ? cleanBaseUrl.substring(0, cleanBaseUrl.length() - 7) : cleanBaseUrl;
        if (cleanBaseUrl.endsWith("/")) {
            cleanBaseUrl = cleanBaseUrl.substring(0, cleanBaseUrl.length() - 1);
        }
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Duration.ofSeconds(15));
        requestFactory.setReadTimeout(Duration.ofSeconds(180));

        this.restClient = restClientBuilder
                .requestFactory(requestFactory)
                .baseUrl(cleanBaseUrl)
                .build();
        this.serviceKey = serviceKey;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> analyzeProgress(UUID requestId, Map<String, Object> payload) {
        try {
            return restClient.post()
                    .uri("/api/v1/analysis/progress")
                    .header("X-Service-Key", serviceKey)
                    .header("X-Request-Id", requestId.toString())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .body(Map.class);
        } catch (RestClientException ex) {
            log.error("AI progress analysis call failed [requestId={}]: {}", requestId, ex.getMessage(), ex);
            throw new AiServiceException(ErrorCode.AI_SERVICE_UNAVAILABLE, "AI progress analysis service failed: " + ex.getMessage(), ex);
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> estimateMeal(UUID requestId, byte[] fileBytes, String filename, String contentType) {
        MultipartBodyBuilder builder = new MultipartBodyBuilder();
        String safeName = (filename != null && !filename.isBlank()) ? filename : "meal.jpg";
        MediaType partMediaType = MediaType.IMAGE_JPEG;
        if (contentType != null && !contentType.isBlank()) {
            try {
                partMediaType = MediaType.parseMediaType(contentType);
            } catch (IllegalArgumentException ignored) {
                partMediaType = MediaType.IMAGE_JPEG;
            }
        }

        ByteArrayResource resource = new ByteArrayResource(fileBytes) {
            @Override
            public String getFilename() {
                return safeName;
            }
        };
        builder.part("file", resource).contentType(partMediaType);

        try {
            return restClient.post()
                    .uri("/api/v1/estimation/meal")
                    .header("X-Service-Key", serviceKey)
                    .header("X-Request-Id", requestId.toString())
                    .contentType(MediaType.MULTIPART_FORM_DATA)
                    .body(builder.build())
                    .retrieve()
                    .body(Map.class);
        } catch (RestClientException ex) {
            log.error("AI meal estimation call failed [requestId={}]: {}", requestId, ex.getMessage(), ex);
            throw new AiServiceException(ErrorCode.AI_SERVICE_UNAVAILABLE, "AI meal estimation service failed: " + ex.getMessage(), ex);
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> extractBodyComposition(
            UUID requestId, String imageBase64, String mimeType, String imageUrl, Double heightCm) {
        Map<String, Object> payload = new HashMap<>();
        if (imageBase64 != null && !imageBase64.isBlank()) {
            payload.put("image_base64", imageBase64);
        }
        if (mimeType != null && !mimeType.isBlank()) {
            payload.put("mime_type", mimeType);
        }
        if (imageUrl != null && !imageUrl.isBlank()) {
            payload.put("image_url", imageUrl);
        }
        if (heightCm != null) {
            payload.put("height_cm", heightCm);
        }

        log.info("Sending OCR extraction request [requestId={}]: base64Len={}, mimeType={}, heightCm={}",
                requestId, imageBase64 != null ? imageBase64.length() : 0, mimeType, heightCm);

        long start = System.currentTimeMillis();
        try {
            Map<String, Object> response = restClient.post()
                    .uri("/api/v1/ocr/scan")
                    .header("X-Service-Key", serviceKey)
                    .header("X-Request-Id", requestId.toString())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .body(Map.class);

            log.info("AI OCR response received in {}ms [requestId={}]", System.currentTimeMillis() - start, requestId);
            return response;
        } catch (RestClientException ex) {
            log.error("AI OCR request failed after {}ms [requestId={}]: {}", System.currentTimeMillis() - start, requestId, ex.getMessage(), ex);
            throw new AiServiceException(ErrorCode.AI_SERVICE_UNAVAILABLE, "AI OCR service failed: " + ex.getMessage(), ex);
        }
    }
}
