import { Coordinates } from "../types";

export const geocodeAddress = async (address: string): Promise<Coordinates> => {
  if (!(window as any).google || !(window as any).google.maps) {
    throw new Error("Google Maps API not loaded. Please add your API Key to index.html.");
  }

  const geocoder = new (window as any).google.maps.Geocoder();

  try {
    const response = await geocoder.geocode({ address });
    
    if (!response.results || response.results.length === 0) {
      throw new Error("Address not found");
    }

    const location = response.results[0].geometry.location;
    return {
      lat: location.lat(),
      lng: location.lng()
    };
  } catch (error: any) {
    console.error("Geocoding failed for:", address, error);
    if (error.code === 'ZERO_RESULTS') {
      throw new Error("Address not found");
    }
    throw error;
  }
};