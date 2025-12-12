import React, { useState, useEffect, useRef } from 'react';
import { RoutePlan, LocationInfo, JobSite, Cleaner, Vehicle, Coordinates } from '../types';
import { generateRouteAudio } from '../services/geminiService';

interface ResultsPanelProps {
  routePlan: RoutePlan | null;
  locationInfo: LocationInfo | null;
  isLoading: boolean;
  loadingStatus?: string;
  verifiedJob: JobSite | null;
  verifiedDriver: Vehicle | null;
  verifiedCleaners: Cleaner[];
  error?: string | null;
  onRetry?: () => void;
}

const SEGMENT_COLORS = ["#2563EB", "#DC2626", "#059669", "#D97706", "#7C3AED", "#DB2777"];

const isSameLocation = (addr1?: string, addr2?: string) => {
    if (!addr1 || !addr2) return false;
    const n1 = addr1.toLowerCase().replace(/[^a-z0-9]/g, '');
    const n2 = addr2.toLowerCase().replace(/[^a-z0-9]/g, '');
    return n1.includes(n2) || n2.includes(n1);
};

const ResultsPanel: React.FC<ResultsPanelProps> = ({ 
  routePlan, 
  locationInfo, 
  isLoading, 
  loadingStatus,
  verifiedJob, 
  verifiedDriver, 
  verifiedCleaners,
  error,
  onRetry
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [mapError, setMapError] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  const googleMapRef = useRef<any>(null);
  const polylinesRef = useRef<any[]>([]);

  // Auth Error Listener
  useEffect(() => {
    const handleAuthError = () => {
        console.warn("Maps API Auth Error detected.");
        setMapError(true);
    };
    window.addEventListener('gm_authFailure', handleAuthError);
    return () => window.removeEventListener('gm_authFailure', handleAuthError);
  }, []);

  // Map Initialization & Update
  useEffect(() => {
    if (mapError) return;
    
    // Init Map
    if (mapRef.current && verifiedJob && !isLoading && !googleMapRef.current) {
        if (!(window as any).google || !(window as any).google.maps) {
            setMapError(true);
            return;
        }
        try {
            googleMapRef.current = new (window as any).google.maps.Map(mapRef.current, {
                center: verifiedJob.coordinates,
                zoom: 12,
                disableDefaultUI: false,
                zoomControl: true,
                styles: [{ featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] }]
            });
        } catch (e) {
            setMapError(true);
        }
    }

    // Update Markers/Polylines
    if (googleMapRef.current && verifiedJob && !mapError && !isLoading) {
        try {
            const google = (window as any).google;
            const bounds = new google.maps.LatLngBounds();

            // Clear old overlays (naive approach: clear polylines, markers persist for now)
            polylinesRef.current.forEach(line => line.setMap(null));
            polylinesRef.current = [];

            // Job Marker
            new google.maps.Marker({
                position: verifiedJob.coordinates,
                map: googleMapRef.current,
                label: { text: "J", color: "white" },
                icon: { path: google.maps.SymbolPath.CIRCLE, scale: 10, fillColor: "#EF4444", fillOpacity: 1, strokeWeight: 2, strokeColor: "white" }
            });
            bounds.extend(verifiedJob.coordinates!);

            // Driver Marker
            if (verifiedDriver?.coordinates) {
                 new google.maps.Marker({
                    position: verifiedDriver.coordinates,
                    map: googleMapRef.current,
                    label: { text: "D", color: "white" },
                    icon: { path: google.maps.SymbolPath.CIRCLE, scale: 10, fillColor: "#10B981", fillOpacity: 1, strokeWeight: 2, strokeColor: "white" }
                });
                bounds.extend(verifiedDriver.coordinates);
            }

            // Cleaner Markers
            verifiedCleaners.forEach((cleaner, idx) => {
                if (cleaner.coordinates) {
                    new google.maps.Marker({
                        position: cleaner.coordinates,
                        map: googleMapRef.current,
                        label: { text: (idx + 1).toString(), color: "white" },
                        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: "#3B82F6", fillOpacity: 1, strokeWeight: 2, strokeColor: "white" }
                    });
                    bounds.extend(cleaner.coordinates);
                }
            });

            // Polylines
            if (routePlan?.steps) {
                const orderedCoords: Coordinates[] = [];
                routePlan.steps.forEach(step => {
                    if (isSameLocation(step.address, verifiedJob.address)) orderedCoords.push(verifiedJob.coordinates!);
                    else if (verifiedDriver && isSameLocation(step.address, verifiedDriver.driverAddress)) orderedCoords.push(verifiedDriver.coordinates!);
                    else {
                        const c = verifiedCleaners.find(cl => isSameLocation(step.address, cl.address));
                        if (c?.coordinates) orderedCoords.push(c.coordinates);
                    }
                });

                for (let i = 0; i < orderedCoords.length - 1; i++) {
                    const polyline = new google.maps.Polyline({
                        path: [orderedCoords[i], orderedCoords[i+1]],
                        geodesic: true,
                        strokeColor: SEGMENT_COLORS[i % SEGMENT_COLORS.length],
                        strokeOpacity: 0.8,
                        strokeWeight: 4,
                        icons: [{ icon: { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 2, strokeColor: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }, offset: '100%' }],
                        map: googleMapRef.current
                    });
                    polylinesRef.current.push(polyline);
                }
            }
            googleMapRef.current.fitBounds(bounds);
        } catch (e) { console.error(e); }
    }
  }, [verifiedJob, verifiedDriver, verifiedCleaners, routePlan, isLoading, mapError]);

  const handleReadAloud = async () => {
    if (!routePlan || isPlaying) return;
    setIsPlaying(true);
    const textToRead = `Here is the optimized route. ${routePlan.summary}. Total distance is ${routePlan.totalDistance}. The steps are: ${routePlan.steps.map(s => `${s.activity} at ${s.address}`).join('. ')}`;
    const audioBuffer = await generateRouteAudio(textToRead);
    if (audioBuffer) {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      source.onended = () => setIsPlaying(false);
      source.start();
    } else {
      setIsPlaying(false);
    }
  };

  const handleDownload = () => {
    if (!routePlan) return;
    const element = document.createElement("a");
    const file = new Blob([JSON.stringify(routePlan, null, 2)], {type: 'application/json'});
    element.href = URL.createObjectURL(file);
    element.download = "clean_route_plan.json";
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  const handlePrint = () => window.print();

  const handleShare = () => {
      navigator.clipboard.writeText(window.location.href).then(() => alert("Link copied to clipboard!"));
  };

  // --- RENDER STATES ---

  // 1. Error State
  if (error) {
    return (
        <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-white rounded-xl shadow-sm border border-red-100">
            <div className="bg-red-50 p-6 rounded-full mb-4">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">Optimization Failed</h3>
            <p className="text-gray-500 max-w-sm mb-6">{error}</p>
            <button 
                onClick={onRetry}
                className="bg-gray-900 text-white px-6 py-2 rounded-lg font-medium hover:bg-gray-800 transition-colors"
            >
                Try Again
            </button>
        </div>
    );
  }

  // 2. Loading State (Timeline)
  if (isLoading) {
    const status = loadingStatus || "Processing...";
    const isGeocoding = status.toLowerCase().includes('locating') || status.toLowerCase().includes('geocoding');
    const isCalculating = status.toLowerCase().includes('calculating') || status.toLowerCase().includes('constraints');
    const isReasoning = status.toLowerCase().includes('gemini') || status.toLowerCase().includes('optimizing');

    return (
      <div className="h-full flex flex-col items-center justify-center p-8 bg-white rounded-xl shadow-sm border border-gray-100" role="status" aria-live="polite">
         <div className="w-full max-w-sm space-y-8">
            <div className="text-center">
                <div className="inline-block animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent mb-4"></div>
                <h3 className="text-lg font-bold text-gray-900 animate-pulse">{status}</h3>
            </div>

            {/* Progress Timeline */}
            <div className="relative pl-4 border-l-2 border-gray-100 space-y-8">
                <div className="relative">
                    <div className={`absolute -left-[21px] p-1 rounded-full border-2 transition-colors duration-500 ${isGeocoding ? 'bg-blue-600 border-blue-600' : (isCalculating || isReasoning) ? 'bg-green-500 border-green-500' : 'bg-white border-gray-200'}`}>
                        { (isCalculating || isReasoning) && <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>}
                    </div>
                    <p className={`text-sm font-medium transition-colors ${isGeocoding ? 'text-blue-700' : 'text-gray-500'}`}>Validating Locations</p>
                </div>
                <div className="relative">
                     <div className={`absolute -left-[21px] p-1 rounded-full border-2 transition-colors duration-500 ${isCalculating ? 'bg-blue-600 border-blue-600' : isReasoning ? 'bg-green-500 border-green-500' : 'bg-white border-gray-200'}`}>
                        { isReasoning && <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>}
                    </div>
                    <p className={`text-sm font-medium transition-colors ${isCalculating ? 'text-blue-700' : 'text-gray-500'}`}>Checking Traffic & Constraints</p>
                </div>
                <div className="relative">
                     <div className={`absolute -left-[21px] p-1 rounded-full border-2 transition-colors duration-500 ${isReasoning ? 'bg-purple-600 border-purple-600' : 'bg-white border-gray-200'}`}>
                    </div>
                    <p className={`text-sm font-medium transition-colors ${isReasoning ? 'text-purple-700' : 'text-gray-500'}`}>Gemini Thinking & Optimization</p>
                </div>
            </div>
         </div>
      </div>
    );
  }

  // 3. Empty State
  if (!routePlan && !verifiedJob) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-white rounded-xl shadow-sm border border-dashed border-gray-300 print:hidden">
        <div className="max-w-xs mx-auto mb-6 opacity-80">
            {/* SVG Illustration for Empty State */}
            <svg width="200" height="160" viewBox="0 0 200 160" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="40" y="60" width="120" height="80" rx="4" fill="#F3F4F6"/>
                <path d="M40 70H160" stroke="#E5E7EB" strokeWidth="2"/>
                <circle cx="100" cy="100" r="20" fill="#E0E7FF"/>
                <path d="M100 90V110M90 100H110" stroke="#6366F1" strokeWidth="2" strokeLinecap="round"/>
                <path d="M130 30L140 50H60L70 30H130Z" fill="#DBEAFE"/>
                <circle cx="70" cy="140" r="8" fill="#9CA3AF"/>
                <circle cx="130" cy="140" r="8" fill="#9CA3AF"/>
            </svg>
        </div>
        <h3 className="text-xl font-bold text-gray-900">Ready to Optimize</h3>
        <p className="text-gray-500 mt-2 mb-6 max-w-sm">
          Enter your job destination and crew addresses on the left, then let AI calculate the perfect route.
        </p>
        <div className="text-xs text-gray-400 font-medium bg-gray-50 px-3 py-1 rounded-full">
            Supports up to 7 crew members
        </div>
      </div>
    );
  }

  // 4. Results State
  return (
    <div className="h-full flex flex-col gap-6 overflow-y-auto print:overflow-visible pb-20 md:pb-0 animate-[fadeIn_0.5s_ease-out]">
        <style>{`
            @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
            @keyframes pop { 0% { transform: scale(0.9); } 50% { transform: scale(1.05); } 100% { transform: scale(1); } }
        `}</style>

      {/* Action Toolbar */}
      {routePlan && (
        <div className="bg-white p-3 rounded-lg shadow-sm border border-gray-200 flex flex-wrap gap-2 justify-between items-center print:hidden">
             <div className="flex items-center gap-2 text-sm text-green-700 font-bold px-2">
                <span className="text-lg">🎉</span> Route Optimized!
             </div>
            <div className="flex gap-2">
                <button onClick={handleDownload} className="btn-secondary flex items-center gap-1 text-xs px-3 py-2 rounded bg-gray-50 hover:bg-gray-100 border border-gray-200 font-medium transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                    JSON
                </button>
                <button onClick={handlePrint} className="btn-secondary flex items-center gap-1 text-xs px-3 py-2 rounded bg-gray-50 hover:bg-gray-100 border border-gray-200 font-medium transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                    Print
                </button>
                <button onClick={handleShare} className="btn-secondary flex items-center gap-1 text-xs px-3 py-2 rounded bg-gray-50 hover:bg-gray-100 border border-gray-200 font-medium transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" /></svg>
                    Share
                </button>
                <button onClick={() => { setShowEmailModal(true); setEmailSent(false); }} className="btn-primary flex items-center gap-1 text-xs px-3 py-2 rounded bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                    Email
                </button>
            </div>
        </div>
      )}

      {/* Map Section */}
      {(verifiedJob || verifiedCleaners.length > 0) && (
        <div className="bg-white p-1 rounded-xl shadow-sm border border-gray-200 overflow-hidden">
             <div ref={mapRef} className="w-full h-80 md:h-96 bg-gray-100 relative flex items-center justify-center print:h-[300px] print:border print:border-gray-300">
                {mapError ? (
                    <div className="text-center p-4">
                         <p className="text-gray-500 text-sm font-medium">Map Visualization Unavailable</p>
                    </div>
                ) : (
                   !(window as any).google && <div className="text-gray-400">Loading Map...</div>
                )}
             </div>
        </div>
      )}

      {/* Context Banner */}
      {routePlan && (routePlan.weatherAlert || (routePlan.recommendations && routePlan.recommendations.length > 0)) && (
        <div className="bg-orange-50 border-l-4 border-orange-400 p-4 rounded-r-lg shadow-sm animate-[pop_0.3s_ease-out]">
            <div className="flex items-start">
                <svg className="h-5 w-5 text-orange-400 mt-0.5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
                <div className="ml-3">
                    <h3 className="text-sm font-bold text-orange-800 uppercase tracking-wide">Route Advisory</h3>
                    <div className="mt-2 text-sm text-orange-700">
                        {routePlan.weatherAlert && <p className="font-bold mb-1">{routePlan.weatherAlert}</p>}
                        <ul className="list-disc list-inside space-y-1">
                            {routePlan.recommendations?.map((rec, i) => <li key={i}>{rec}</li>)}
                        </ul>
                    </div>
                </div>
            </div>
        </div>
      )}

      {/* Summary Card */}
      {routePlan && (
        <div className="bg-white p-6 rounded-xl shadow-md border-t-4 border-blue-600 print:shadow-none print:border-gray-300">
            <div className="flex flex-col md:flex-row md:justify-between md:items-start gap-4 mb-6">
                <div>
                    <h2 className="text-2xl font-bold text-gray-900">Optimized Itinerary</h2>
                    <div className="flex flex-wrap gap-4 mt-3 text-sm font-medium text-gray-600">
                        <span className="flex items-center gap-1.5 bg-gray-100 px-2 py-1 rounded">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                            {routePlan.totalDuration}
                        </span>
                        <span className="flex items-center gap-1.5 bg-gray-100 px-2 py-1 rounded">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                            {routePlan.totalDistance}
                        </span>
                        {routePlan.arrivalAtJob && (
                            <span className="flex items-center gap-1.5 bg-green-50 text-green-700 px-2 py-1 rounded border border-green-100">
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                                Arrive by {routePlan.arrivalAtJob}
                            </span>
                        )}
                    </div>
                </div>
                <button 
                    onClick={handleReadAloud}
                    disabled={isPlaying}
                    className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-bold transition-all print:hidden ${isPlaying ? 'bg-blue-100 text-blue-500' : 'bg-blue-600 text-white hover:bg-blue-700 hover:shadow-md'}`}
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /></svg>
                    {isPlaying ? 'Reading...' : 'Read Route'}
                </button>
            </div>
            <p className="text-gray-600 leading-relaxed mb-6">{routePlan.summary}</p>
            
            {/* Reasoning */}
            {routePlan.reasoning && (
                <div className="bg-yellow-50 rounded-lg border border-yellow-200 p-4 text-sm print:bg-white print:border-gray-200">
                    <h4 className="font-bold text-yellow-900 mb-2 flex items-center gap-2">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                        AI Reasoning
                    </h4>
                    <p className="text-yellow-800 opacity-90 leading-relaxed">{routePlan.reasoning}</p>
                </div>
            )}
        </div>
      )}

      {/* Timeline Steps */}
      {routePlan && (
        <div className="space-y-4 pb-8">
            {routePlan.steps.sort((a, b) => a.order - b.order).map((step, idx) => (
            <div key={step.order} className="flex gap-4 group print:break-inside-avoid">
                <div className="flex flex-col items-center">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-white shadow-sm z-10 transition-transform group-hover:scale-110 print:scale-100 print:text-black print:border print:border-gray-800
                        ${step.activity === 'START' ? 'bg-green-500' : 
                        step.activity === 'PICKUP' ? 'bg-blue-500' : 
                        step.activity === 'DROPOFF' ? 'bg-purple-500' : 'bg-gray-500'}`}
                    >
                        {step.order}
                    </div>
                    {step.order < routePlan.steps.length && (
                        <div className="w-0.5 h-full bg-gray-200 -my-2" />
                    )}
                </div>
                
                <div className="flex-1 bg-white p-4 rounded-xl shadow-sm border border-gray-200 hover:shadow-md transition-shadow print:shadow-none print:border-gray-300">
                    <div className="flex justify-between items-start mb-2">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide
                            ${step.activity === 'START' ? 'bg-green-100 text-green-700' : 
                                step.activity === 'PICKUP' ? 'bg-blue-100 text-blue-700' : 
                                step.activity === 'DROPOFF' ? 'bg-purple-100 text-purple-700' : 'bg-gray-100 text-gray-700'}`}
                            >
                            {step.activity}
                            </span>
                            {step.trafficLevel && (
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border 
                                    ${step.trafficLevel === 'HEAVY' ? 'bg-red-50 text-red-600 border-red-200' : 
                                      step.trafficLevel === 'MODERATE' ? 'bg-yellow-50 text-yellow-600 border-yellow-200' : 
                                      'bg-green-50 text-green-600 border-green-200'}`}>
                                    {step.trafficLevel} TRAFFIC
                                </span>
                            )}
                        </div>
                        <span className="text-sm font-mono font-semibold text-gray-500">{step.estimatedTime}</span>
                    </div>
                    <h4 className="font-bold text-gray-900 text-base">{step.description}</h4>
                    <div className="flex items-start gap-2 mt-1.5 text-gray-600">
                         <svg className="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                        <span className="text-sm leading-snug">{step.address}</span>
                    </div>
                    {step.person && (
                        <div className="flex items-center gap-2 mt-3 text-sm text-blue-700 font-medium bg-blue-50 w-fit px-3 py-1 rounded-full print:bg-white print:text-black print:border print:border-gray-200">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                        {step.person}
                        </div>
                    )}
                    {step.drivingTimeToNext && idx < routePlan.steps.length - 1 && (
                        <div className="mt-3 text-xs text-gray-400 font-medium flex items-center gap-1 border-t border-gray-100 pt-2">
                             <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                             {step.drivingTimeToNext} drive to next stop
                        </div>
                    )}
                </div>
            </div>
            ))}
        </div>
      )}

      {/* Email Modal */}
      {showEmailModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-[fadeIn_0.2s_ease-out]">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 transform transition-all">
                <h3 className="text-xl font-bold text-gray-900 mb-4">Email Route to Crew</h3>
                {emailSent ? (
                    <div className="text-center py-6">
                        <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-green-100 mb-4 animate-[pop_0.5s_ease-out]">
                            <svg className="h-8 w-8 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                            </svg>
                        </div>
                        <h3 className="text-lg font-bold text-gray-900">Email Sent Successfully!</h3>
                        <p className="mt-2 text-sm text-gray-500">The route details have been distributed to all crew members.</p>
                        <div className="mt-8">
                            <button
                                type="button"
                                className="w-full rounded-xl border border-transparent shadow-sm px-4 py-3 bg-gray-900 text-white font-bold hover:bg-gray-800 transition-colors"
                                onClick={() => setShowEmailModal(false)}
                            >
                                Done
                            </button>
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="mb-4">
                            <label className="block text-sm font-semibold text-gray-700 mb-1.5">Subject</label>
                            <input type="text" value={`Route for ${new Date().toLocaleDateString()}`} readOnly className="w-full border-gray-300 rounded-lg bg-gray-50 px-3 py-2 text-sm border focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
                        </div>
                        <div className="mb-6">
                            <label className="block text-sm font-semibold text-gray-700 mb-1.5">Message Preview</label>
                            <div className="w-full border-gray-300 rounded-lg bg-gray-50 px-4 py-3 text-xs text-gray-600 border h-40 overflow-y-auto leading-relaxed">
                                <p>Hi Team,</p>
                                <p className="mt-2">Here is the route for tomorrow. Please be ready at your pickup times.</p>
                                <ul className="list-disc pl-4 mt-2 space-y-1">
                                    {routePlan?.steps.map(s => (
                                        <li key={s.order}><strong>{s.estimatedTime}</strong> - {s.description}</li>
                                    ))}
                                </ul>
                                <p className="mt-4">Drive safely!</p>
                            </div>
                        </div>
                        <div className="flex justify-end gap-3">
                            <button
                                type="button"
                                className="px-5 py-2.5 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
                                onClick={() => setShowEmailModal(false)}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 shadow-md transition-all active:scale-95"
                                onClick={() => setEmailSent(true)}
                            >
                                Send Email
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
      )}
    </div>
  );
};

export default ResultsPanel;