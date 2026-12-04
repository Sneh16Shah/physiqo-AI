package com.physiqo.product.dto;

import lombok.Data;
import java.math.BigDecimal;
import java.util.UUID;

@Data
public class ProductDto {
    private UUID id;
    private String name;
    private String brand;
    private String category;
    private String description;
    private String imageUrl;
    private String barcode;
    private Boolean isVerified;
    private BigDecimal currentLowestPrice;
    private BigDecimal servingSize;
    private String servingUnit;
    private BigDecimal caloriesPerServing;
    private BigDecimal proteinPerServing;
    private BigDecimal carbsPerServing;
    private BigDecimal fatPerServing;
}
