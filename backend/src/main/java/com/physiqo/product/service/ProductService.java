package com.physiqo.product.service;

import com.physiqo.common.exception.BusinessRuleException;
import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.common.exception.ValidationException;
import com.physiqo.notification.entity.Notification;
import com.physiqo.notification.service.NotificationService;
import com.physiqo.product.dto.ProductComparisonDto;
import com.physiqo.product.dto.ProductDto;
import com.physiqo.product.dto.ProductNutritionDto;
import com.physiqo.product.dto.ProductPriceDto;
import com.physiqo.product.entity.PriceAlert;
import com.physiqo.product.entity.Product;
import com.physiqo.product.entity.ProductNutrition;
import com.physiqo.product.entity.ProductPrice;
import com.physiqo.product.repository.PriceAlertRepository;
import com.physiqo.product.repository.ProductNutritionRepository;
import com.physiqo.product.repository.ProductPriceRepository;
import com.physiqo.product.repository.ProductRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ProductService {

    private final ProductRepository productRepository;
    private final ProductNutritionRepository nutritionRepository;
    private final ProductPriceRepository priceRepository;
    private final PriceAlertRepository priceAlertRepository;
    private final NotificationService notificationService;

    @Transactional(readOnly = true)
    public List<ProductDto> searchProducts(String query, String category, String brand, Boolean isVerified) {
        String cleanCategory = (category != null && !category.isBlank()) ? category.trim() : null;
        String cleanBrand = (brand != null && !brand.isBlank()) ? brand.trim() : null;
        Boolean verifiedFilter = Boolean.TRUE.equals(isVerified) ? Boolean.TRUE : null;

        List<Product> products = productRepository.searchProducts(cleanCategory, cleanBrand, verifiedFilter);
        if (query != null && !query.isBlank()) {
            String q = query.trim().toLowerCase();
            products = products.stream()
                    .filter(p -> (p.getName() != null && p.getName().toLowerCase().contains(q))
                            || (p.getBrand() != null && p.getBrand().toLowerCase().contains(q)))
                    .toList();
        }
        return products.stream().map(this::toDto).toList();
    }

    @Transactional(readOnly = true)
    public Product getProduct(UUID id) {
        return productRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_PRODUCT, "Product not found: " + id));
    }

    @Transactional(readOnly = true)
    public ProductDto getProductDto(UUID id) {
        return toDto(getProduct(id));
    }

    @Transactional
    public ProductDto createProduct(Product product) {
        if (product.getName() == null || product.getName().isBlank()) {
            throw new ValidationException("Product name is required");
        }
        if (product.getCategory() == null || product.getCategory().isBlank()) {
            product.setCategory("OTHER");
        }
        if (product.getIsVerified() == null) {
            product.setIsVerified(false);
        }
        return toDto(productRepository.save(product));
    }

    @Transactional
    public ProductDto updateProduct(UUID id, Product updatedProduct) {
        Product p = getProduct(id);
        if (updatedProduct.getName() != null && !updatedProduct.getName().isBlank()) {
            p.setName(updatedProduct.getName().trim());
        }
        if (updatedProduct.getBrand() != null) {
            p.setBrand(updatedProduct.getBrand().trim());
        }
        if (updatedProduct.getCategory() != null && !updatedProduct.getCategory().isBlank()) {
            p.setCategory(updatedProduct.getCategory().trim());
        }
        if (updatedProduct.getDescription() != null) {
            p.setDescription(updatedProduct.getDescription());
        }
        if (updatedProduct.getImageUrl() != null) {
            p.setImageUrl(updatedProduct.getImageUrl());
        }
        if (updatedProduct.getBarcode() != null) {
            p.setBarcode(updatedProduct.getBarcode());
        }
        return toDto(productRepository.save(p));
    }

    @Transactional
    public ProductPrice addPrice(UUID productId, ProductPrice price) {
        if (price.getPrice() == null || price.getPrice().compareTo(BigDecimal.ZERO) <= 0) {
            throw new ValidationException("Product price must be greater than zero");
        }
        if (price.getStoreName() == null || price.getStoreName().isBlank()) {
            throw new ValidationException("Store name is required");
        }
        Product product = getProduct(productId);
        price.setProduct(product);
        if (price.getCurrency() == null || price.getCurrency().isBlank()) {
            price.setCurrency("USD");
        }
        if (price.getIsAvailable() == null) {
            price.setIsAvailable(true);
        }
        ProductPrice saved = priceRepository.save(price);

        // Notify users with active price alerts when price meets or drops below target
        if (Boolean.TRUE.equals(saved.getIsAvailable())) {
            List<PriceAlert> matchingAlerts = priceAlertRepository.findByProductIdAndIsActiveTrue(productId);
            for (PriceAlert alert : matchingAlerts) {
                if (alert.getUserId() != null && alert.getTargetPrice() != null
                        && saved.getPrice().compareTo(alert.getTargetPrice()) <= 0) {
                    Notification notification = Notification.builder()
                            .userId(alert.getUserId())
                            .type("PRICE_DROP")
                            .title("Price Drop Alert: " + product.getName())
                            .message(String.format("%s is now %s %.2f at %s (your target: %.2f).",
                                    product.getName(), saved.getCurrency(), saved.getPrice(),
                                    saved.getStoreName(), alert.getTargetPrice()))
                            .actionUrl("/products/" + productId)
                            .isRead(false)
                            .build();
                    notificationService.create(notification);
                }
            }
        }
        return saved;
    }

    @Transactional(readOnly = true)
    public List<ProductPrice> getPrices(UUID productId) {
        getProduct(productId);
        return priceRepository.findByProductIdOrderByCreatedAtDesc(productId);
    }

    @Transactional(readOnly = true)
    public List<ProductComparisonDto> getComparison(List<UUID> ids) {
        if (ids == null || ids.isEmpty()) {
            throw new ValidationException("At least one product id is required for comparison");
        }
        if (ids.size() > 6) {
            throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "At most 6 products can be compared at once");
        }
        return ids.stream().distinct().map(id -> {
            Product p = getProduct(id);
            ProductComparisonDto dto = new ProductComparisonDto();
            dto.setProduct(toDto(p));

            nutritionRepository.findByProductId(id).ifPresent(n -> {
                ProductNutritionDto ndto = new ProductNutritionDto();
                ndto.setServingSize(n.getServingSize() != null ? n.getServingSize().doubleValue() : null);
                ndto.setServingUnit(n.getServingUnit());
                ndto.setCalories(n.getCalories() != null ? n.getCalories().doubleValue() : null);
                ndto.setProtein(n.getProtein() != null ? n.getProtein().doubleValue() : null);
                ndto.setCarbs(n.getCarbs() != null ? n.getCarbs().doubleValue() : null);
                ndto.setFat(n.getFat() != null ? n.getFat().doubleValue() : null);
                dto.setNutrition(ndto);
            });

            List<ProductPriceDto> prices = priceRepository.findByProductIdOrderByCreatedAtDesc(id).stream()
                    .map(pr -> {
                        ProductPriceDto pdto = new ProductPriceDto();
                        pdto.setId(pr.getId());
                        pdto.setStoreName(pr.getStoreName());
                        pdto.setPrice(pr.getPrice());
                        pdto.setCurrency(pr.getCurrency());
                        pdto.setIsAvailable(pr.getIsAvailable());
                        return pdto;
                    })
                    .toList();
            dto.setPrices(prices);
            return dto;
        }).toList();
    }

    public ProductDto toDto(Product p) {
        ProductDto dto = new ProductDto();
        dto.setId(p.getId());
        dto.setName(p.getName());
        dto.setBrand(p.getBrand());
        dto.setCategory(p.getCategory() != null ? p.getCategory() : "OTHER");
        dto.setDescription(p.getDescription());
        dto.setImageUrl(p.getImageUrl());
        dto.setBarcode(p.getBarcode());
        dto.setIsVerified(Boolean.TRUE.equals(p.getIsVerified()));

        Optional<ProductPrice> lowestPrice = priceRepository.findByProductIdOrderByCreatedAtDesc(p.getId()).stream()
                .filter(pr -> pr.getPrice() != null && !Boolean.FALSE.equals(pr.getIsAvailable()))
                .min(Comparator.comparing(ProductPrice::getPrice));
        lowestPrice.ifPresent(pr -> dto.setCurrentLowestPrice(pr.getPrice()));

        nutritionRepository.findByProductId(p.getId()).ifPresent((ProductNutrition n) -> {
            dto.setServingSize(n.getServingSize());
            dto.setServingUnit(n.getServingUnit());
            dto.setCaloriesPerServing(n.getCalories());
            dto.setProteinPerServing(n.getProtein());
            dto.setCarbsPerServing(n.getCarbs());
            dto.setFatPerServing(n.getFat());
        });

        return dto;
    }
}
