package com.physiqo.product.controller;

import com.physiqo.common.security.CurrentUser;
import com.physiqo.common.security.UserPrincipal;
import com.physiqo.product.dto.ProductComparisonDto;
import com.physiqo.product.dto.ProductDto;
import com.physiqo.product.entity.Product;
import com.physiqo.product.entity.ProductPrice;
import com.physiqo.product.entity.ProductVerification;
import com.physiqo.product.service.ProductService;
import com.physiqo.product.service.VerificationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/products")
@RequiredArgsConstructor
public class ProductController {

    private final ProductService productService;
    private final VerificationService verificationService;

    @GetMapping
    public List<ProductDto> getProducts(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) Boolean isVerified) {
        return productService.searchProducts(query, category, brand, isVerified);
    }

    @GetMapping("/{id}")
    public ProductDto getProduct(@PathVariable UUID id) {
        return productService.getProductDto(id);
    }

    @PostMapping
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ProductDto> createProduct(@Valid @RequestBody ProductUpsertRequest request) {
        Product p = new Product();
        p.setName(request.getName());
        p.setBrand(request.getBrand());
        p.setCategory(request.getCategory());
        p.setDescription(request.getDescription());
        p.setImageUrl(request.getImageUrl());
        p.setBarcode(request.getBarcode());
        p.setIsVerified(false);
        return ResponseEntity.status(HttpStatus.CREATED).body(productService.createProduct(p));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ProductDto updateProduct(@PathVariable UUID id, @Valid @RequestBody ProductUpsertRequest request) {
        Product p = new Product();
        p.setName(request.getName());
        p.setBrand(request.getBrand());
        p.setCategory(request.getCategory());
        p.setDescription(request.getDescription());
        p.setImageUrl(request.getImageUrl());
        p.setBarcode(request.getBarcode());
        return productService.updateProduct(id, p);
    }

    @GetMapping("/compare")
    public List<ProductComparisonDto> compareProducts(@RequestParam List<UUID> ids) {
        return productService.getComparison(ids);
    }

    @PostMapping("/{id}/prices")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ProductPrice> addPrice(
            @PathVariable UUID id,
            @Valid @RequestBody AddProductPriceRequest request) {
        ProductPrice price = new ProductPrice();
        price.setStoreName(request.getStoreName());
        price.setPrice(request.getPrice());
        price.setCurrency(request.getCurrency());
        price.setUrl(request.getUrl());
        price.setIsAvailable(request.getIsAvailable());
        return ResponseEntity.status(HttpStatus.CREATED).body(productService.addPrice(id, price));
    }

    @GetMapping("/{id}/prices")
    public List<ProductPrice> getPrices(@PathVariable UUID id) {
        return productService.getPrices(id);
    }

    @PostMapping("/{id}/verify")
    @PreAuthorize("hasRole('ADMIN')")
    public ProductVerification verifyProduct(
            @CurrentUser UserPrincipal currentUser,
            @PathVariable UUID id,
            @Valid @RequestBody SubmitVerificationRequest request) {
        Product p = productService.getProduct(id);
        ProductVerification verification = new ProductVerification();
        verification.setProduct(p);
        verification.setStatus(request.getStatus());
        verification.setRemarks(request.getRemarks());
        verification.setVerifiedBy(currentUser.getId());
        return verificationService.submitVerification(verification);
    }

    @Data
    public static class ProductUpsertRequest {
        @NotBlank(message = "Product name is required")
        @Size(max = 200)
        private String name;

        @Size(max = 120)
        private String brand;

        @Size(max = 60)
        private String category;

        @Size(max = 2000)
        private String description;

        @Size(max = 1000)
        private String imageUrl;

        @Size(max = 100)
        private String barcode;
    }

    @Data
    public static class AddProductPriceRequest {
        @NotBlank(message = "Store name is required")
        @Size(max = 120)
        private String storeName;

        @NotNull(message = "Price is required")
        @DecimalMin(value = "0.01", message = "Price must be greater than zero")
        private BigDecimal price;

        @Size(max = 10)
        private String currency;

        @Size(max = 1000)
        private String url;

        private Boolean isAvailable;
    }

    @Data
    public static class SubmitVerificationRequest {
        @NotBlank(message = "Verification status is required")
        @Size(max = 50)
        private String status;

        @Size(max = 1000)
        private String remarks;
    }
}
