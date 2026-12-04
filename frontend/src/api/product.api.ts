import apiClient from './client';

export interface Product {
  id: string;
  name: string;
  brand: string;
  category: string;
  description?: string;
  is_verified: boolean;
  serving_size?: number;
  servings_per_container?: number;
  calories_per_serving?: number;
  protein_per_serving?: number;
  carbs_per_serving?: number;
  fat_per_serving?: number;
  ingredients?: string[];
  current_lowest_price?: number;
  image_url?: string;
}

export interface ProductFilterParams {
  query?: string;
  category?: string;
  brand?: string;
  is_verified?: boolean;
  min_price?: number;
  max_price?: number;
  page?: number;
  limit?: number;
}

export interface PriceAlert {
  id: string;
  product_id: string;
  target_price: number;
  is_active: boolean;
  product?: Product;
}

export interface PriceHistoryParams {
  days?: number;
}

const normalizeProduct = (raw: any): Product => ({
  id: raw.id,
  name: raw.name || 'Unnamed Product',
  brand: raw.brand || '',
  category: raw.category || 'OTHER',
  description: raw.description ?? undefined,
  is_verified: Boolean(raw.isVerified ?? raw.is_verified),
  serving_size: raw.servingSize ?? raw.serving_size ?? undefined,
  servings_per_container: raw.servingsPerContainer ?? raw.servings_per_container ?? undefined,
  calories_per_serving: raw.caloriesPerServing ?? raw.calories_per_serving ?? undefined,
  protein_per_serving: raw.proteinPerServing ?? raw.protein_per_serving ?? undefined,
  carbs_per_serving: raw.carbsPerServing ?? raw.carbs_per_serving ?? undefined,
  fat_per_serving: raw.fatPerServing ?? raw.fat_per_serving ?? undefined,
  ingredients: raw.ingredients,
  current_lowest_price: raw.currentLowestPrice != null
    ? Number(raw.currentLowestPrice)
    : raw.current_lowest_price != null
      ? Number(raw.current_lowest_price)
      : undefined,
  image_url: raw.imageUrl ?? raw.image_url ?? undefined,
});

const normalizeComparison = (raw: any): Product => {
  if (raw?.product) {
    const base = normalizeProduct(raw.product);
    const nutrition = raw.nutrition;
    const prices = Array.isArray(raw.prices) ? raw.prices : [];
    const availablePrices = prices
      .filter((pr: any) => pr.price != null && pr.isAvailable !== false)
      .map((pr: any) => Number(pr.price));
    const lowest = availablePrices.length > 0 ? Math.min(...availablePrices) : base.current_lowest_price;
    return {
      ...base,
      current_lowest_price: lowest,
      serving_size: base.serving_size ?? nutrition?.servingSize ?? undefined,
      calories_per_serving: base.calories_per_serving ?? nutrition?.calories ?? undefined,
      protein_per_serving: base.protein_per_serving ?? nutrition?.protein ?? undefined,
      carbs_per_serving: base.carbs_per_serving ?? nutrition?.carbs ?? undefined,
      fat_per_serving: base.fat_per_serving ?? nutrition?.fat ?? undefined,
    };
  }
  return normalizeProduct(raw);
};

const normalizeAlert = (raw: any): PriceAlert => ({
  id: raw.id,
  product_id: raw.productId ?? raw.product_id ?? raw.product?.id ?? '',
  target_price: Number(raw.targetPrice ?? raw.target_price ?? 0),
  is_active: raw.isActive ?? raw.is_active ?? true,
  product: raw.product ? normalizeProduct(raw.product) : undefined,
});

export const productApi = {
  getProducts: async (params?: ProductFilterParams) => {
    const queryParams: Record<string, any> = {};
    if (params?.query?.trim()) queryParams.query = params.query.trim();
    if (params?.category?.trim()) queryParams.category = params.category.trim();
    if (params?.brand?.trim()) queryParams.brand = params.brand.trim();
    if (params?.is_verified === true) queryParams.isVerified = true;

    const response = await apiClient.get('/products', { params: queryParams });
    const rawList = Array.isArray(response.data) ? response.data : response.data?.items || [];
    return rawList.map(normalizeProduct);
  },

  getProductById: async (id: string) => {
    const response = await apiClient.get(`/products/${id}`);
    return normalizeProduct(response.data);
  },

  createProduct: async (data: any) => {
    const response = await apiClient.post('/products', data);
    return normalizeProduct(response.data);
  },

  updateProduct: async (id: string, data: any) => {
    const response = await apiClient.put(`/products/${id}`, data);
    return normalizeProduct(response.data);
  },

  addPrice: async (productId: string, data: any) => {
    const response = await apiClient.post(`/products/${productId}/prices`, data);
    return response.data;
  },

  getPriceHistory: async (productId: string, params?: PriceHistoryParams) => {
    const response = await apiClient.get(`/products/${productId}/prices`, { params });
    return response.data;
  },

  submitVerification: async (productId: string, payload: any) => {
    const response = await apiClient.post(`/products/${productId}/verify`, payload);
    return response.data;
  },

  compareProducts: async (ids: string[]) => {
    const response = await apiClient.get('/products/compare', {
      params: { ids: ids.join(',') },
    });
    const list = Array.isArray(response.data) ? response.data : [];
    return list.map(normalizeComparison);
  },

  getPriceAlerts: async () => {
    const response = await apiClient.get('/price-alerts');
    const list = Array.isArray(response.data) ? response.data : response.data?.items || [];
    return list.map(normalizeAlert);
  },

  createPriceAlert: async (data: { product_id?: string; productId?: string; target_price?: number; targetPrice?: number }) => {
    const response = await apiClient.post('/price-alerts', {
      productId: data.productId ?? data.product_id,
      targetPrice: data.targetPrice ?? data.target_price,
    });
    return normalizeAlert(response.data);
  },

  updatePriceAlert: async (id: string, data: { target_price?: number; targetPrice?: number; is_active?: boolean; isActive?: boolean }) => {
    const response = await apiClient.put(`/price-alerts/${id}`, {
      targetPrice: data.targetPrice ?? data.target_price,
      isActive: data.isActive ?? data.is_active,
    });
    return normalizeAlert(response.data);
  },

  deletePriceAlert: async (id: string) => {
    const response = await apiClient.delete(`/price-alerts/${id}`);
    return response.data;
  },
};
