import { GoogleGenAI, Type, Modality } from "@google/genai";
import { JobSite, Cleaner, Vehicle, RoutePlan, LocationInfo, Coordinates } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

// Helper to delay execution
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// 1. Route Optimization using Thinking Mode (Gemini 3 Pro)
export const generateRoutePlan = async (
  jobSite: JobSite,
  cleaners: Cleaner[],
  vehicle: Vehicle,
  weatherCondition: string = 'Clear',
  trafficContext: string = '' // <--- NEW: Plug-and-play traffic data
): Promise<RoutePlan> => {
  const prompt = `
    You are an expert logistics optimizer specializing in carpool routing.

    PROBLEM:
    Optimize pickup sequence for cleaning crew carpool to minimize total travel time.

    INPUTS:
    - Job Site: ${jobSite.buildingName || 'Destination'} at ${jobSite.address} (Lat: ${jobSite.coordinates?.lat}, Lng: ${jobSite.coordinates?.lng})
    - Arrival Time Needed: ${jobSite.arrivalTime}
    - Driver: ${vehicle.driverName} starting from ${vehicle.driverAddress} (Lat: ${vehicle.coordinates?.lat}, Lng: ${vehicle.coordinates?.lng})
    - Vehicle Capacity: ${vehicle.capacity} passengers (excluding driver)
    - Passengers to Pick Up:
    ${cleaners.map(c => `  * ${c.name} at ${c.address} (Lat: ${c.coordinates?.lat}, Lng: ${c.coordinates?.lng})`).join('\n')}
    - Current Weather/Conditions: ${weatherCondition}

    ${trafficContext ? `
    ================================================================
    ${trafficContext}
    ================================================================
    INSTRUCTION: The data above is REAL GROUND TRUTH from Google Maps. 
    1. You MUST use these exact duration/distance values. Do not guess.
    2. If the matrix says "6 hours", do not hallucinate "15 minutes".
    3. If the travel times make the ${jobSite.arrivalTime} arrival impossible, you must state this in the 'reasoning'.
    ` : 'NOTE: Estimate travel times based on standard urban driving speeds (30mph city / 60mph highway).'}

    CONSTRAINTS:
    1. The driver starts at their location, picks up all cleaners, and ends at the Job Site.
    2. Each cleaner picked up exactly once.
    3. Arrive at job site within ±15 min of ${jobSite.arrivalTime}.
    4. No cleaner's detour >20 min beyond their direct route (estimate).
    5. CONSIDER TRAFFIC: Estimate typical traffic congestion for ${jobSite.arrivalTime} in this area.
    6. CONSIDER WEATHER: If weather is Rain, Snow, or Ice, add 15-20% safety buffer to all travel times.

    OPTIMIZATION OBJECTIVES:
    Primary: Minimize total travel time
    Secondary: Minimize individual wait times
    Tertiary: Geographic clustering efficiency

    OUTPUT REQUIRED (JSON format):
    Output strictly valid JSON matching the schema.
    include a "reasoning" field explaining the optimization logic.
    include "recommendations" based on traffic/weather (e.g. "Leave 10m early due to rain").
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-pro-preview",
      contents: prompt,
      config: {
        // LATENCY OPTIMIZATION: Reduced thinking budget from 32768 to 2048.
        thinkingConfig: { thinkingBudget: 2048 },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reasoning: { type: Type.STRING, description: "Explain logic, mentioning clustering, constraints, and traffic considerations." },
            summary: { type: Type.STRING, description: "A brief summary of the route efficiency." },
            totalDistance: { type: Type.STRING },
            totalDuration: { type: Type.STRING },
            arrivalAtJob: { type: Type.STRING },
            individualDrivingSaved: { type: Type.STRING },
            weatherAlert: { type: Type.STRING, description: "Short warning if weather impacts route (e.g. '⚠️ Snow: +15% time added'), else null." },
            recommendations: { 
              type: Type.ARRAY, 
              items: { type: Type.STRING }, 
              description: "List of 2-3 smart tips (e.g. 'Heavy traffic expected on I-90', 'Leave early')." 
            },
            steps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  order: { type: Type.INTEGER },
                  activity: { type: Type.STRING, enum: ['START', 'PICKUP', 'DROPOFF', 'END'] },
                  description: { type: Type.STRING },
                  address: { type: Type.STRING },
                  person: { type: Type.STRING, nullable: true },
                  estimatedTime: { type: Type.STRING },
                  drivingTimeToNext: { type: Type.STRING },
                  trafficLevel: { type: Type.STRING, enum: ['LIGHT', 'MODERATE', 'HEAVY'], description: "Estimated traffic congestion for this leg." }
                },
                required: ['order', 'activity', 'description', 'address', 'estimatedTime', 'trafficLevel']
              }
            }
          },
          required: ['summary', 'steps', 'reasoning', 'recommendations']
        }
      }
    });

    if (response.text) {
      return JSON.parse(response.text) as RoutePlan;
    }
    throw new Error("No response text generated");
  } catch (error) {
    console.error("Route generation failed:", error);
    throw error;
  }
};

// 2. Maps Grounding to verify location (Gemini 2.5 Flash)
export const verifyLocationDetails = async (address: string): Promise<LocationInfo | null> => {
  const maxAttempts = 5;
  let attempts = 0;

  while (attempts < maxAttempts) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Find information about this location: ${address}. Return the official name, formatted address, and a short summary of what is at this location.`,
        config: {
          tools: [{ googleMaps: {} }],
        },
      });

      const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      const mapChunk = groundingChunks?.find(c => c.maps);

      if (mapChunk && mapChunk.maps) {
        return {
          name: mapChunk.maps.title || "Unknown Location",
          formattedAddress: address, 
          googleMapsUri: mapChunk.maps.uri || "",
          summary: response.text || "No summary available."
        };
      }
      
      return {
        name: "Location Info",
        formattedAddress: address,
        googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
        summary: response.text
      };

    } catch (error: any) {
       attempts++;
       const isRateLimit = error.status === 429 || error.code === 429 || error.message?.includes('429');
       if (isRateLimit && attempts < maxAttempts) {
         console.warn(`Loc info rate limit. Retrying in ${attempts * 2000}ms`);
         await wait(2000 * attempts);
         continue;
       }
       // If not rate limit, or max attempts reached, return null
       console.warn("Location verification failed:", error);
       return null;
    }
  }
  return null;
};

// 3. Geocoding using Gemini (Bypasses Client-side Maps API requirements)
export const getCoordinates = async (address: string): Promise<Coordinates> => {
  // Increased maxAttempts to 10 to robustly handle 429 bursts
  const maxAttempts = 10;
  let attempts = 0;

  while (attempts < maxAttempts) {
      try {
        // We use Gemini with Maps tool to find the location, then ask it to extract coordinates in JSON
        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: `Find the latitude and longitude coordinates for: "${address}". 
                     Output strictly valid JSON with keys "lat" and "lng" (numbers). 
                     Example: { "lat": 41.8781, "lng": -87.6298 }`,
          config: {
            tools: [{ googleMaps: {} }],
          },
        });

        const text = response.text || "";
        // Regex to find JSON block in case of extra text
        const jsonMatch = text.match(/\{[\s\S]*?\}/);
        
        if (jsonMatch) {
          const json = JSON.parse(jsonMatch[0]);
          if (typeof json.lat === 'number' && typeof json.lng === 'number') {
            return { lat: json.lat, lng: json.lng };
          }
        }
        
        throw new Error("Could not parse coordinates from Gemini response");

      } catch (error: any) {
        attempts++;
        const isRateLimit = error.status === 429 || error.code === 429 || error.message?.includes('429') || error.message?.includes('quota');
        
        if (isRateLimit && attempts < maxAttempts) {
            // Aggressive backoff: 2s, 4s, 6s... up to 18s
            const delay = attempts * 2000;
            console.warn(`Rate limit hit for ${address}. Attempt ${attempts}/${maxAttempts}. Retrying in ${delay}ms...`);
            await wait(delay); 
            continue;
        }

        console.error("Gemini geocoding failed:", error);
        throw new Error("Address could not be located.");
      }
  }
  throw new Error("Address could not be located.");
};

// 4. TTS for reading the route (Gemini 2.5 Flash TTS)
export const generateRouteAudio = async (text: string): Promise<AudioBuffer | null> => {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) return null;

    // Decode Base64
    const binaryString = atob(base64Audio);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    
    // Gemini TTS returns raw PCM (16-bit, 24kHz, Mono)
    
    // Ensure byte length is even for Int16Array
    const alignedLen = bytes.length % 2 === 0 ? bytes.length : bytes.length - 1;
    const dataInt16 = new Int16Array(bytes.buffer, 0, alignedLen / 2);
    
    // Use OfflineAudioContext to create the buffer without taking up hardware resources
    const AudioContextClass = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
    const audioContext = new AudioContextClass(1, dataInt16.length, 24000);
    
    // Create buffer
    const audioBuffer = audioContext.createBuffer(1, dataInt16.length, 24000);
    const channelData = audioBuffer.getChannelData(0);
    
    for (let i = 0; i < dataInt16.length; i++) {
        // Normalize 16-bit integer to [-1.0, 1.0] float
        channelData[i] = dataInt16[i] / 32768.0;
    }
    
    return audioBuffer;
  } catch (error) {
    console.error("TTS generation failed:", error);
    return null;
  }
};