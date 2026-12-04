package com.physiqo.product.service;

import com.physiqo.common.exception.BusinessRuleException;
import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.common.exception.ValidationException;
import com.physiqo.product.dto.PriceAlertDto;
import com.physiqo.product.entity.PriceAlert;
import com.physiqo.product.entity.Product;
import com.physiqo.product.repository.PriceAlertRepository;
import com.physiqo.product.repository.ProductRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class PriceAlertService {

    private final PriceAlertRepository priceAlertRepository;
    private final ProductRepository productRepository;
    private final ProductService productService;

    @Transactional
    public PriceAlertDto createAlert(UUID userId, UUID productId, BigDecimal targetPrice) {
        if (productId == null) {
            throw new ValidationException("productId is required");
        }
        if (targetPrice == null || targetPrice.compareTo(BigDecimal.ZERO) <= 0) {
            throw new ValidationException("targetPrice must be greater than zero");
        }

        Product product = productRepository.findById(productId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_PRODUCT, "Product not found: " + productId));

        if (priceAlertRepository.findByUserIdAndProductId(userId, productId).isPresent()) {
            throw new BusinessRuleException(ErrorCode.ALERT_ALREADY_EXISTS, "Price alert already exists for this product");
        }

        PriceAlert alert = new PriceAlert();
        alert.setUserId(userId);
        alert.setProduct(product);
        alert.setTargetPrice(targetPrice);
        alert.setIsActive(true);

        return toDto(priceAlertRepository.save(alert));
    }

    @Transactional(readOnly = true)
    public List<PriceAlertDto> getUserAlerts(UUID userId) {
        return priceAlertRepository.findByUserId(userId).stream()
                .map(this::toDto)
                .toList();
    }

    @Transactional
    public PriceAlertDto updateAlert(UUID id, UUID userId, BigDecimal targetPrice, Boolean isActive) {
        PriceAlert alert = priceAlertRepository.findById(id)
                .filter(a -> userId.equals(a.getUserId()))
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_PRICE_ALERT, "Price alert not found: " + id));

        if (targetPrice != null) {
            if (targetPrice.compareTo(BigDecimal.ZERO) <= 0) {
                throw new ValidationException("targetPrice must be greater than zero");
            }
            alert.setTargetPrice(targetPrice);
        }
        if (isActive != null) {
            alert.setIsActive(isActive);
        }
        return toDto(priceAlertRepository.save(alert));
    }

    @Transactional
    public void deleteAlert(UUID id, UUID userId) {
        PriceAlert alert = priceAlertRepository.findById(id)
                .filter(a -> userId.equals(a.getUserId()))
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_PRICE_ALERT, "Price alert not found: " + id));
        priceAlertRepository.delete(alert);
    }

    private PriceAlertDto toDto(PriceAlert alert) {
        PriceAlertDto dto = new PriceAlertDto();
        dto.setId(alert.getId());
        dto.setProductId(alert.getProduct() != null ? alert.getProduct().getId() : null);
        dto.setTargetPrice(alert.getTargetPrice());
        dto.setIsActive(Boolean.TRUE.equals(alert.getIsActive()));
        if (alert.getProduct() != null) {
            dto.setProduct(productService.toDto(alert.getProduct()));
        }
        return dto;
    }
}
