package com.physiqo.ai.validation;

import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;

@Component
public class AiResponseValidator {

    private static final double MIN_CONFIDENCE_THRESHOLD = 0.70;
    private static final double REQUIRES_REVIEW_THRESHOLD = 0.85;
    private static final List<String> CONFIDENCE_KEYS = List.of("confidence", "confidence_score", "overall_confidence");

    public boolean isConfident(double confidence) {
        return confidence >= MIN_CONFIDENCE_THRESHOLD;
    }

    public boolean requiresHumanReview(double confidence) {
        return confidence < REQUIRES_REVIEW_THRESHOLD;
    }

    public double extractConfidence(Map<String, Object> aiResponse) {
        if (aiResponse == null) {
            return 0.0;
        }
        Double topLevel = findConfidence(aiResponse);
        if (topLevel != null) {
            return topLevel;
        }
        Object nestedData = aiResponse.get("data");
        if (nestedData instanceof Map<?, ?> dataMap) {
            Double nested = findConfidence(dataMap);
            if (nested != null) {
                return nested;
            }
        }
        return 0.0;
    }

    private Double findConfidence(Map<?, ?> map) {
        for (String key : CONFIDENCE_KEYS) {
            Object val = map.get(key);
            if (val instanceof Number num) {
                return num.doubleValue();
            }
        }
        return null;
    }
}
