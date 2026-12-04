package com.physiqo.nutrition.entity;

import com.physiqo.common.entity.AuditableEntity;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import lombok.*;

import java.math.BigDecimal;
import java.util.UUID;

@Entity
@Table(name = "foods")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Food extends AuditableEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.AUTO)
    private UUID id;

    @NotBlank(message = "Food name is required")
    @Column(nullable = false)
    private String name;

    private String brand;

    @NotNull(message = "Serving size is required")
    @PositiveOrZero(message = "Serving size must be >= 0")
    @Column(name = "serving_size_g", nullable = false)
    private BigDecimal servingSizeG;

    @Column(name = "serving_label")
    private String servingLabel;

    @NotNull(message = "Calories are required")
    @PositiveOrZero(message = "Calories must be >= 0")
    @Column(name = "calories_kcal", nullable = false)
    private BigDecimal caloriesKcal;

    @NotNull(message = "Protein is required")
    @PositiveOrZero(message = "Protein must be >= 0")
    @Column(name = "protein_g", nullable = false)
    private BigDecimal proteinG;

    @NotNull(message = "Carbs are required")
    @PositiveOrZero(message = "Carbs must be >= 0")
    @Column(name = "carbs_g", nullable = false)
    private BigDecimal carbsG;

    @NotNull(message = "Fat is required")
    @PositiveOrZero(message = "Fat must be >= 0")
    @Column(name = "fat_g", nullable = false)
    private BigDecimal fatG;

    @Column(name = "fiber_g")
    private BigDecimal fiberG;

    @Column(name = "sugar_g")
    private BigDecimal sugarG;

    @Column(name = "sodium_mg")
    private BigDecimal sodiumMg;

    @Builder.Default
    @Column(name = "is_custom", nullable = false)
    private boolean custom = false;

    @Column(name = "created_by")
    private UUID createdBy;

    @Builder.Default
    @Column(nullable = false)
    private boolean verified = false;

    @Enumerated(EnumType.STRING)
    @Column(name = "dietary_type", length = 20)
    @Builder.Default
    private DietaryType dietaryType = DietaryType.VEG;
}
