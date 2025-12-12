# CleanRoute Optimizer

**CleanRoute Optimizer** is an intelligent logistics application built with React, TypeScript, and the Google Gemini API. It is designed to optimize carpool routes for cleaning crews, ensuring efficiency by calculating the best pickup sequence based on real-world constraints.

![Status](https://img.shields.io/badge/Status-Active-success)
![Tech](https://img.shields.io/badge/Tech-React%20%7C%20Gemini%20API%20%7C%20Google%20Maps-blue)

## 🚀 Features

### 🧠 AI-Powered Routing
- **Gemini 3 Pro (Thinking Mode)**: Uses advanced reasoning to solve the Traveling Salesperson Problem (TSP) while considering soft constraints like "arrive within ±15 mins" and "minimize individual wait times."
- **Traffic Awareness**: Integrates **Google Maps Distance Matrix API** to feed ground-truth travel times into the AI, preventing "hallucinated" drive times.
- **Weather Adaptation**: Automatically adjusts travel buffers based on user-selected conditions (Rain, Snow, Ice).

### 📍 Robust Geocoding
- **Resilient Location Service**: Uses a sequential retry logic with exponential backoff to handle API rate limits (429 errors) gracefully.
- **Hybrid Approach**: Utilizes Gemini with Google Maps tools to find coordinates without requiring a paid Geocoding API on the client side for every request.

### 🗣️ Multimodal Interaction
- **Chat Assistant**: A text-based conversational interface to fill out the form using natural language (`gemini-2.5-flash`).
- **Live Voice Assistant**: Real-time, low-latency voice interaction using the **Gemini Live API** over WebSockets.
- **Text-to-Speech**: Reads the optimized route summary aloud to the driver (`gemini-2.5-flash-preview-tts`).

### 🗺️ Visualization
- **Interactive Map**: Displays the Job Site, Driver Start, and Cleaner Pickups on a Google Map.
- **Route Polylines**: Visualizes the optimized path sequence.

---

## 🛠️ Technical Architecture

The application follows a loosely coupled architecture to ensure stability:

1.  **Input & Validation**: User provides Job, Driver, and Cleaner details.
2.  **Geocoding (Sequential)**: The app locates coordinates for all addresses. To prevent hitting Gemini Rate Limits (15 RPM on free tier), requests are spaced 2 seconds apart.
3.  **Distance Matrix (Ground Truth)**:
    *   The app calculates actual driving distances between all points (`Driver -> A`, `A -> B`, `B -> Job`, etc.) using the Google Maps SDK.
    *   This data is formatted into a context string.
4.  **LLM Optimization**:
    *   The prompt, combined with the "Traffic Context," is sent to **Gemini 3 Pro**.
    *   The AI reasons through the constraints and outputs a JSON `RoutePlan`.
5.  **Presentation**: Results are rendered as a timeline and map overlay.

---

## ⚙️ Configuration & Setup

### Prerequisites
1.  **Node.js** (v18+)
2.  **Google Cloud Project** with the following APIs enabled:
    *   Google Gemini API
    *   Maps JavaScript API
    *   Distance Matrix API
    *   Places API

### Installation

1.  **Clone the repository**
    ```bash
    git clone https://github.com/your-username/cleanroute-optimizer.git
    cd cleanroute-optimizer
    ```

2.  **Install dependencies**
    ```bash
    npm install
    ```

3.  **Environment Variables**
    Create a `.env` file (or configure your build environment) with your Gemini API Key:
    ```env
    API_KEY=AIzaSy...YourGeminiKey...
    ```

4.  **Google Maps Key**
    Open `index.html` and replace the placeholder key in the script tag:
    ```html
    <script src="https://maps.googleapis.com/maps/api/js?key=YOUR_MAPS_API_KEY&libraries=places"></script>
    ```

5.  **Run the app**
    ```bash
    npm start
    ```

---

## 🧩 Key Files

| File | Description |
| :--- | :--- |
| `App.tsx` | Main orchestrator. Manages state and coordinates the flow between Geocoding, Matrix API, and AI. |
| `services/geminiService.ts` | Handles all interactions with the Gemini SDK (Generation, Tools, TTS). |
| `services/distanceMatrixService.ts` | **Plug-and-Play Service**. Fetches real traffic data. Can be disabled via `ENABLE_DISTANCE_MATRIX` in `App.tsx`. |
| `components/LiveAssistant.tsx` | Implements the WebSocket connection for the Gemini Live API (Audio-in/Audio-out). |
| `components/ResultsPanel.tsx` | Renders the visual timeline, Google Map integration, and email modal. |

---

## ⚠️ Limitations & Notes

*   **API Rate Limits**: The app includes specific delays (`setTimeout`) in `App.tsx` and `geminiService.ts` to stay within the Gemini Free Tier limits (15 RPM). Removing these delays on a free tier key will cause `429 Resource Exhausted` errors.
*   **Distance Matrix Cost**: The Google Maps Distance Matrix API is a paid service. The code calculates `(N+2)^2` elements per request.
*   **Microphone Access**: The Live Assistant requires the app to be served over **HTTPS** (or `localhost`) to access the microphone.

---

## 📜 License

[MIT](LICENSE)
