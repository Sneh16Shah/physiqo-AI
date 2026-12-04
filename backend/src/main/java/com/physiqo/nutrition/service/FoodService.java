package com.physiqo.nutrition.service;

import com.physiqo.common.exception.AuthenticationException;
import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.nutrition.entity.DietaryType;
import com.physiqo.nutrition.entity.Food;
import com.physiqo.nutrition.repository.FoodRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class FoodService {

    private final FoodRepository foodRepository;

    @Transactional(readOnly = true)
    public Page<Food> searchFoods(String search, Boolean custom, DietaryType dietaryType, UUID userId, Pageable pageable) {
        String searchParam = (search != null && !search.isBlank()) ? "%" + search.trim().toLowerCase() + "%" : null;
        return foodRepository.searchFoods(searchParam, custom, dietaryType, userId, pageable);
    }

    @Transactional(readOnly = true)
    public Food getFoodById(UUID id, UUID userId) {
        Food food = foodRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_FOOD, "Food item not found: " + id));
        if (food.isCustom() && !userId.equals(food.getCreatedBy())) {
            throw new AuthenticationException(ErrorCode.FORBIDDEN, "Access denied for custom food item");
        }
        return food;
    }

    @Transactional
    public Food createCustomFood(UUID userId, Food food) {
        food.setCustom(true);
        food.setCreatedBy(userId);
        food.setVerified(false);
        if (food.getDietaryType() == null) {
            food.setDietaryType(DietaryType.VEG);
        }
        return foodRepository.save(food);
    }
}
