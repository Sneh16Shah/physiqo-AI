package com.physiqo.product.controller;

import com.physiqo.common.security.CurrentUser;
import com.physiqo.common.security.UserPrincipal;
import com.physiqo.product.dto.PriceAlertDto;
import com.physiqo.product.service.PriceAlertService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/price-alerts")
@RequiredArgsConstructor
public class PriceAlertController {

    private final PriceAlertService priceAlertService;

    @PostMapping
    public ResponseEntity<PriceAlertDto> createAlert(
            @CurrentUser UserPrincipal currentUser,
            @Valid @RequestBody CreatePriceAlertRequest request) {
        PriceAlertDto created = priceAlertService.createAlert(
                currentUser.getId(), request.getProductId(), request.getTargetPrice());
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping
    public List<PriceAlertDto> getAlerts(@CurrentUser UserPrincipal currentUser) {
        return priceAlertService.getUserAlerts(currentUser.getId());
    }

    @PutMapping("/{id}")
    public PriceAlertDto updateAlert(
            @CurrentUser UserPrincipal currentUser,
            @PathVariable UUID id,
            @Valid @RequestBody UpdatePriceAlertRequest request) {
        return priceAlertService.updateAlert(
                id, currentUser.getId(), request.getTargetPrice(), request.getIsActive());
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteAlert(
            @CurrentUser UserPrincipal currentUser,
            @PathVariable UUID id) {
        priceAlertService.deleteAlert(id, currentUser.getId());
        return ResponseEntity.noContent().build();
    }

    @Data
    public static class CreatePriceAlertRequest {
        @NotNull(message = "productId is required")
        private UUID productId;

        @NotNull(message = "targetPrice is required")
        @DecimalMin(value = "0.01", message = "targetPrice must be greater than zero")
        private BigDecimal targetPrice;
    }

    @Data
    public static class UpdatePriceAlertRequest {
        @DecimalMin(value = "0.01", message = "targetPrice must be greater than zero")
        private BigDecimal targetPrice;
        private Boolean isActive;
    }
}
