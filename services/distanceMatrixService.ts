import { Coordinates } from "../types";

export interface NamedLocation {
  id: string;
  name: string;
  coordinates: Coordinates;
}

/**
 * Calculates the driving time and distance between all pairs of locations.
 * Returns a formatted string optimized for LLM consumption.
 * 
 * @param locations Array of all locations involved (Driver, Cleaners, Job)
 */
export const calculateDistanceMatrix = async (locations: NamedLocation[]): Promise<string> => {
  if (locations.length < 2) return "";
  
  // 1. Check if Google Maps SDK is ready
  if (!(window as any).google || !(window as any).google.maps) {
    console.warn("Google Maps API not loaded. Skipping Distance Matrix.");
    return "";
  }

  const service = new (window as any).google.maps.DistanceMatrixService();
  const points = locations.map(l => ({ lat: l.coordinates.lat, lng: l.coordinates.lng }));
  const names = locations.map(l => l.name);

  try {
    // 2. Call Google Maps Distance Matrix API
    // Note: Client-side limits usually allow ~25 origins/destinations.
    // With 7 cleaners + driver + job = 9 points. 9x9 = 81 elements.
    // This might require splitting into batches if we exceed 100 elements (max for standard plan).
    // For < 10 locations, a single call is fine.
    const response = await service.getDistanceMatrix({
      origins: points,
      destinations: points,
      travelMode: 'DRIVING',
      drivingOptions: {
        departureTime: new Date(Date.now() + 1000 * 60 * 60 * 12), // Guessing "tomorrow" roughly, or just use standard driving time
        trafficModel: 'bestguess'
      }
    });

    if (!response.rows) return "";

    // 3. Format the output for the AI prompt
    // We want to generate a clear text block like:
    // "From [Driver] to [Cleaner 1]: 15 mins (5 miles)"
    let contextString = "REAL-WORLD TRAFFIC DATA (GROUND TRUTH):\n";
    let impossibleRouteDetected = false;

    response.rows.forEach((row: any, i: number) => {
      row.elements.forEach((element: any, j: number) => {
        if (i === j) return; // Skip self-to-self

        const from = names[i];
        const to = names[j];

        if (element.status === 'OK') {
            const duration = element.duration.text;
            const distance = element.distance.text;
            
            // Heuristic Check: If any leg is > 3 hours, flag it for the AI
            const durationSeconds = element.duration.value;
            if (durationSeconds > 10800) impossibleRouteDetected = true;

            contextString += `- ${from} -> ${to}: ${duration} (${distance})\n`;
        } else {
            contextString += `- ${from} -> ${to}: ROUTE NOT FOUND (Possible invalid location or crossing ocean)\n`;
        }
      });
    });

    if (impossibleRouteDetected) {
        contextString += "\nCRITICAL WARNING: The Distance Matrix indicates extremely long travel times (> 3 hours). The locations provided may be in different states or unconnected regions. You MUST report this in the 'reasoning' and 'weatherAlert' fields.\n";
    }

    return contextString;

  } catch (error) {
    console.error("Distance Matrix failed:", error);
    // Fail gracefully - return empty string so app falls back to AI guessing
    return "";
  }
};