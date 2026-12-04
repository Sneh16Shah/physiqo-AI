package com.physiqo.nutrition.entity;

import com.physiqo.common.entity.AuditableEntity;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "nutrition_goals")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class NutritionGoal extends AuditableEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.AUTO)
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @NotNull(message = "Calorie target is required")
    @PositiveOrZero(message = "Calorie target must be >= 0")
    @Column(name = "calories_kcal")
    private BigDecimal caloriesKcal;

    @NotNull(message = "Protein target is required")
    @PositiveOrZero(message = "Protein target must be >= 0")
    @Column(name = "protein_g")
    private BigDecimal proteinG;

    @NotNull(message = "Carbs target is required")
    @PositiveOrZero(message = "Carbs target must be >= 0")
    @Column(name = "carbs_g")
    private BigDecimal carbsG;

    @NotNull(message = "Fat target is required")
    @PositiveOrZero(message = "Fat target must be >= 0")
    @Column(name = "fat_g")
    private BigDecimal fatG;

    @Column(name = "effective_from", nullable = false)
    private LocalDate effectiveFrom;

    @Column(name = "effective_to")
    private LocalDate effectiveTo;
}
