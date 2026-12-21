package com.physiqo.workout.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ExerciseSetRequest {
    /** Existing set ID when updating a session; ignored (nullified) on creation. */
    private UUID id;

    @Valid
    @NotNull(message = "Exercise reference is required")
    private ExerciseRefDto exercise;

    @NotNull(message = "Set number is required")
    @Min(value = 1, message = "Set number must be at least 1")
    private Integer setNumber;

    @Size(max = 50)
    private String setType;

    @DecimalMin(value = "0", message = "Weight must be 0 or greater")
    private BigDecimal weightKg;

    @Min(value = 0, message = "Reps must be 0 or greater")
    private Integer reps;

    @Min(value = 0, message = "Duration must be 0 or greater")
    private Integer durationSeconds;

    @DecimalMin(value = "0", message = "Distance must be 0 or greater")
    private BigDecimal distanceMeters;

    @DecimalMin(value = "0", message = "Speed must be 0 or greater")
    private BigDecimal speedKph;

    @DecimalMin(value = "0", message = "Incline must be 0 or greater")
    private BigDecimal inclinePercent;

    @DecimalMin(value = "0", message = "RPE must be 0 or greater")
    private BigDecimal rpe;

    private Boolean completed;

    @Size(max = 1000)
    private String notes;
}
