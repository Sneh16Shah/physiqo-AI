package com.physiqo.product.dto;

import lombok.Data;

@Data
public class ProductNutritionDto {
    private Double servingSize;
    private String servingUnit;
    private Double calories;
    private Double protein;
    private Double carbs;
    private Double fat;
}
