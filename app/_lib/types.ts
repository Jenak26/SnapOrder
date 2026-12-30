/** Primary result returned by /api/analyze-image */
export interface AnalyzeImageResult {
  dish_name: string;
  confidence: number;
  cuisine: string;
  search_query: string;
}

/** Downstream match used by DemoPreview / RestaurantCards */
export interface MatchResult {
  name: string;
  restaurant: string;
  distance: string;
  price: string;
  match: number;
  rating: number;
  deliveryTime: string;
  image: string;
}

export interface AnalyzeResponse {
  success: true;
  analysis: AnalyzeImageResult;
  /** Demo mode only. */
  results: MatchResult[];
}

export interface AnalyzeError {
  success: false;
  error: string;
}

export type AnalyzeResult = AnalyzeResponse | AnalyzeError;
