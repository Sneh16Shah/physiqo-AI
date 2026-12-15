package com.physiqo.ai.service;

import com.physiqo.ai.client.AiServiceClient;
import com.physiqo.ai.dto.InsightDto;
import com.physiqo.ai.entity.AiInsight;
import com.physiqo.ai.repository.AiInsightRepository;
import com.physiqo.ai.validation.AiResponseValidator;
import com.physiqo.bodycomp.entity.BodyCompositionMeasurement;
import com.physiqo.bodycomp.entity.BodyCompositionReport;
import com.physiqo.bodycomp.repository.BodyCompositionReportRepository;
import com.physiqo.common.exception.AiServiceException;
import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.common.exception.ValidationException;
import com.physiqo.nutrition.entity.Meal;
import com.physiqo.nutrition.entity.MealItem;
import com.physiqo.nutrition.repository.MealRepository;
import com.physiqo.storage.dto.FileResponseDto;
import com.physiqo.storage.service.StorageService;
import com.physiqo.workout.entity.WorkoutSession;
import com.physiqo.workout.repository.WorkoutSessionRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class AiOrchestrationService {

    private final AiServiceClient aiServiceClient;
    private final AiResponseValidator aiResponseValidator;
    private final AiInsightRepository aiInsightRepository;
    private final StorageService storageService;
    private final BodyCompositionReportRepository bodyCompReportRepository;
    private final WorkoutSessionRepository workoutSessionRepository;
    private final MealRepository mealRepository;

    @Transactional
    public Map<String, Object> analyzeProgress(UUID userId, Map<String, Object> payload) {
        Map<String, Object> input = payload != null ? payload : Map.of();
        int timeframeDays = extractTimeframeDays(input);

        List<Map<String, Object>> metrics = extractProvidedMetrics(input);
        if (metrics.isEmpty()) {
            metrics = buildUserMetricsSnapshot(userId, timeframeDays);
        }

        if (metrics.isEmpty()) {
            throw new AiServiceException(
                    ErrorCode.AI_INSUFFICIENT_DATA,
                    "Log at least one workout, meal, or body composition report before generating AI insights."
            );
        }

        Map<String, Object> aiPayload = new HashMap<>();
        aiPayload.put("user_id", userId.toString());
        aiPayload.put("metrics", metrics);
        aiPayload.put("timeframe_days", timeframeDays);

        UUID requestId = UUID.randomUUID();
        Map<String, Object> response = aiServiceClient.analyzeProgress(requestId, aiPayload);

        double confidence = aiResponseValidator.extractConfidence(response);
        if (aiResponseValidator.isConfident(confidence)) {
            persistInsightsFromResponse(userId, response, confidence);
        }

        return response;
    }

    @Transactional
    public Map<String, Object> estimateMeal(UUID userId, MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ValidationException("Please upload a non-empty meal photo.");
        }
        String contentType = file.getContentType();
        if (contentType == null || !contentType.startsWith("image/")) {
            throw new ValidationException("Meal estimation requires an image file.");
        }

        byte[] fileBytes;
        try {
            fileBytes = file.getBytes();
        } catch (IOException ex) {
            throw new ValidationException("Unable to read uploaded meal image: " + ex.getMessage());
        }

        FileResponseDto fileInfo = null;
        try {
            fileInfo = storageService.uploadFile(userId, file, "MEAL");
        } catch (Exception ex) {
            log.warn("Object storage unavailable for meal archive; continuing AI estimation without saving file: {}", ex.getMessage());
        }
        UUID requestId = UUID.randomUUID();
        Map<String, Object> response = aiServiceClient.estimateMeal(
                requestId, fileBytes, file.getOriginalFilename(), contentType);

        if (response != null) {
            Map<String, Object> enriched = new LinkedHashMap<>(response);
            if (fileInfo != null) {
                enriched.put("fileId", fileInfo.getId());
                enriched.put("fileUrl", fileInfo.getUrl());
            }
            return enriched;
        }
        return Map.of();
    }

    @Transactional(readOnly = true)
    public List<InsightDto> getInsights(UUID userId) {
        return aiInsightRepository.findByUserIdAndIsDismissedFalseOrderByCreatedAtDesc(userId)
                .stream()
                .map(insight -> InsightDto.builder()
                        .id(insight.getId())
                        .insightType(insight.getInsightType())
                        .content(insight.getContent())
                        .confidence(insight.getConfidence())
                        .createdAt(insight.getCreatedAt())
                        .build())
                .toList();
    }

    @Transactional
    public void dismissInsight(UUID insightId, UUID userId) {
        AiInsight insight = aiInsightRepository.findById(insightId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_INSIGHT, "Insight not found"));

        if (!insight.getUserId().equals(userId)) {
            throw new ResourceNotFoundException(ErrorCode.NOT_FOUND_INSIGHT, "Insight not found for this user");
        }

        insight.setDismissed(true);
        aiInsightRepository.save(insight);
    }

    private int extractTimeframeDays(Map<String, Object> payload) {
        Object raw = payload.containsKey("timeframe_days") ? payload.get("timeframe_days") : payload.get("timeframeDays");
        if (raw instanceof Number num) {
            return Math.max(1, Math.min(365, num.intValue()));
        }
        return 30;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> extractProvidedMetrics(Map<String, Object> payload) {
        Object raw = payload.get("metrics");
        List<Map<String, Object>> result = new ArrayList<>();
        if (raw instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> mapItem) {
                    result.add((Map<String, Object>) mapItem);
                }
            }
        }
        return result;
    }

    private List<Map<String, Object>> buildUserMetricsSnapshot(UUID userId, int timeframeDays) {
        LocalDate endDate = LocalDate.now();
        LocalDate startDate = endDate.minusDays(timeframeDays);
        Instant startInstant = Instant.now().minus(timeframeDays, ChronoUnit.DAYS);
        Instant endInstant = Instant.now();

        List<Map<String, Object>> metrics = new ArrayList<>();

        List<BodyCompositionReport> reports =
                bodyCompReportRepository.findByUserIdAndReportDateBetweenOrderByReportDateAsc(userId, startDate, endDate);
        for (BodyCompositionReport report : reports) {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("type", "body_composition");
            entry.put("date", report.getReportDate().toString());
            entry.put("reportType", report.getReportType());
            for (BodyCompositionMeasurement m : report.getMeasurements()) {
                entry.put(m.getMetricName(), m.getMetricValue());
            }
            metrics.add(entry);
        }

        List<WorkoutSession> sessions = workoutSessionRepository
                .findByUserIdAndStartedAtBetween(userId, startInstant, endInstant, PageRequest.of(0, 30))
                .getContent();
        for (WorkoutSession s : sessions) {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("type", "workout");
            entry.put("date", s.getStartedAt().toString());
            entry.put("name", s.getSessionName());
            entry.put("durationMinutes", s.getDurationMinutes());
            entry.put("totalVolumeKg", s.getTotalVolumeKg());
            entry.put("setCount", s.getSets().size());
            metrics.add(entry);
        }

        List<Meal> meals = mealRepository
                .findByUserIdAndMealDateBetween(userId, startDate, endDate, PageRequest.of(0, 60))
                .getContent();
        for (Meal meal : meals) {
            double cals = 0;
            double protein = 0;
            double carbs = 0;
            double fat = 0;
            for (MealItem item : meal.getItems()) {
                if (item.getFood() == null) continue;
                double qty = item.getQuantity() != null ? item.getQuantity().doubleValue() : 1.0;
                cals += (item.getFood().getCaloriesKcal() != null ? item.getFood().getCaloriesKcal().doubleValue() : 0) * qty;
                protein += (item.getFood().getProteinG() != null ? item.getFood().getProteinG().doubleValue() : 0) * qty;
                carbs += (item.getFood().getCarbsG() != null ? item.getFood().getCarbsG().doubleValue() : 0) * qty;
                fat += (item.getFood().getFatG() != null ? item.getFood().getFatG().doubleValue() : 0) * qty;
            }
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("type", "meal");
            entry.put("date", meal.getMealDate().toString());
            entry.put("mealType", meal.getMealType());
            entry.put("calories", Math.round(cals));
            entry.put("proteinG", Math.round(protein));
            entry.put("carbsG", Math.round(carbs));
            entry.put("fatG", Math.round(fat));
            metrics.add(entry);
        }

        return metrics;
    }

    private void persistInsightsFromResponse(UUID userId, Map<String, Object> response, double confidence) {
        if (response == null) {
            return;
        }
        Map<?, ?> sourceMap = response;
        if (response.get("data") instanceof Map<?, ?> dataMap) {
            sourceMap = dataMap;
        }

        int savedCount = 0;
        Object insightsObj = sourceMap.get("insights");
        if (insightsObj instanceof List<?> list) {
            for (Object obj : list) {
                if (obj instanceof String text && !text.isBlank()) {
                    aiInsightRepository.save(AiInsight.builder()
                            .userId(userId)
                            .insightType("PROGRESS")
                            .content(text.trim())
                            .confidence(confidence)
                            .isDismissed(false)
                            .build());
                    savedCount++;
                } else if (obj instanceof Map<?, ?> itemMap) {
                    String category = itemMap.get("category") != null ? itemMap.get("category").toString().trim() : "PROGRESS";
                    String observation = itemMap.get("observation") != null ? itemMap.get("observation").toString().trim() : "";
                    String trend = itemMap.get("trend") != null ? itemMap.get("trend").toString().trim() : "";
                    if (!observation.isBlank()) {
                        String type = category.isBlank() ? "PROGRESS" : category.toUpperCase();
                        if (type.length() > 50) {
                            type = type.substring(0, 50);
                        }
                        String formatted = trend.isBlank() ? observation : "[" + trend + "] " + observation;
                        aiInsightRepository.save(AiInsight.builder()
                                .userId(userId)
                                .insightType(type)
                                .content(formatted)
                                .confidence(confidence)
                                .isDismissed(false)
                                .build());
                        savedCount++;
                    }
                }
            }
        }

        if (savedCount == 0) {
            Object summary = sourceMap.containsKey("summary") ? sourceMap.get("summary") : sourceMap.get("analysis");
            if (summary != null && !summary.toString().isBlank()) {
                aiInsightRepository.save(AiInsight.builder()
                        .userId(userId)
                        .insightType("PROGRESS")
                        .content(summary.toString().trim())
                        .confidence(confidence)
                        .isDismissed(false)
                        .build());
            }
        }
    }
}
