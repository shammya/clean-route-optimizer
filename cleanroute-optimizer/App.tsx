import React, { useState } from 'react';
import InputForm from './components/InputForm';
import ResultsPanel from './components/ResultsPanel';
import ChatAssistant from './components/ChatAssistant';
import { JobSite, Cleaner, Vehicle, RoutePlan, LocationInfo, Coordinates } from './types';
import { generateRoutePlan, verifyLocationDetails, getCoordinates } from './services/geminiService';
import { calculateDistanceMatrix, NamedLocation } from './services/distanceMatrixService';

// CONFIG: Toggle this to false if you want to remove the integration without deleting files
const ENABLE_DISTANCE_MATRIX = true;

const App: React.FC = () => {
  // --- Global State Hoisted from InputForm ---
  const [jobSite, setJobSite] = useState<JobSite>({ address: '', arrivalTime: '07:00', buildingName: '' });
  const [cleaners, setCleaners] = useState<Cleaner[]>([
    { id: '1', name: '', address: '' },
    { id: '2', name: '', address: '' },
    { id: '3', name: '', address: '' },
  ]);
  const [vehicle, setVehicle] = useState<Vehicle>({ capacity: 4, driverName: '', driverAddress: '' });
  const [weather, setWeather] = useState<string>('Clear');

  // --- Results State ---
  const [routePlan, setRoutePlan] = useState<RoutePlan | null>(null);
  const [locationInfo, setLocationInfo] = useState<LocationInfo | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [geocodingStatus, setGeocodingStatus] = useState<string>('');
  const [geocodingErrors, setGeocodingErrors] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState<string | null>(null);
  
  // Store validated coordinates to pass to ResultsPanel
  const [verifiedJob, setVerifiedJob] = useState<JobSite | null>(null);
  const [verifiedDriver, setVerifiedDriver] = useState<Vehicle | null>(null);
  const [verifiedCleaners, setVerifiedCleaners] = useState<Cleaner[]>([]);

  // Function to wrap the generate logic so ChatAssistant can call it directly
  const triggerGenerate = () => {
     // We can just call handleGenerate with current state
     const activeCleaners = cleaners.filter(c => c.name && c.address);
     if (activeCleaners.length === 0 || !jobSite.address || !vehicle.driverName) {
         setGlobalError("Form incomplete. Please fill in job details, driver, and at least one cleaner.");
         return;
     }
     handleGenerate(jobSite, activeCleaners, vehicle, weather);
  };

  const handleGenerate = async (job: JobSite, activeCleaners: Cleaner[], vehicleData: Vehicle, weatherCond: string) => {
    setIsGenerating(true);
    setGlobalError(null);
    setGeocodingErrors({});
    setRoutePlan(null);
    setLocationInfo(null);
    setVerifiedJob(null);
    setVerifiedDriver(null);
    setVerifiedCleaners([]);
    setGeocodingStatus('Initializing...');

    try {
      // 1. Geocode Job Site using Gemini
      setGeocodingStatus('Locating job site...');
      let jobCoords: Coordinates;
      try {
        jobCoords = await getCoordinates(job.address);
      } catch (e) {
        setGeocodingErrors(prev => ({ ...prev, jobAddress: "Unable to locate address. Please verify." }));
        setGlobalError("We couldn't locate the destination address. Please check for typos.");
        setIsGenerating(false);
        setGeocodingStatus('');
        return;
      }
      const updatedJob = { ...job, coordinates: jobCoords };
      setVerifiedJob(updatedJob);

      // 1b. Geocode Driver Start
      setGeocodingStatus('Locating driver...');
      try {
        // Increase delay to 2000ms to be safer against Rate Limits
        await new Promise(r => setTimeout(r, 2000));
        const driverCoords = await getCoordinates(vehicleData.driverAddress);
        setVerifiedDriver({ ...vehicleData, coordinates: driverCoords });
      } catch (e) {
        setGeocodingErrors(prev => ({ ...prev, driverAddress: "Unable to locate driver address." }));
        setGlobalError("We couldn't locate the driver's start address.");
        setIsGenerating(false);
        return;
      }

      // 2. Geocode Cleaners using Gemini
      setGeocodingStatus('Locating crew members...');
      const updatedCleaners: Cleaner[] = [];
      let hasError = false;
      const newErrors: Record<string, string> = {};

      // Process SEQUENTIALLY to avoid Rate Limits (429 errors)
      // The API has a concurrency limit, so we must not burst 7 requests at once.
      for (let i = 0; i < activeCleaners.length; i++) {
        const cleaner = activeCleaners[i];
        
        // Update status to show progress
        setGeocodingStatus(`Locating crew member ${i + 1} of ${activeCleaners.length}...`);
        
        try {
           // Wait 2000ms between each request to stay under ~20 RPM roughly
           // If on Free Tier (15 RPM), this + retry logic should prevent failure.
           if (i > 0) await new Promise(resolve => setTimeout(resolve, 2000));

           const coords = await getCoordinates(cleaner.address);
           updatedCleaners.push({ ...cleaner, coordinates: coords });
        } catch (e) {
           newErrors[`cleanerAddr_${cleaner.id}`] = "Unable to locate address.";
           hasError = true;
        }
      }

      if (hasError) {
        setGeocodingErrors(prev => ({ ...prev, ...newErrors }));
        setGlobalError("We couldn't find addresses for some crew members. Please verify.");
        setIsGenerating(false);
        setGeocodingStatus('');
        return;
      }
      setVerifiedCleaners(updatedCleaners);

      // Transition State: Geocoding Complete
      setGeocodingStatus('Geocoding verified. Calculating constraints & traffic...');
      
      // Artificial delay to allow user to see the "Calculating" state 
      await new Promise(r => setTimeout(r, 800));

      // --- NEW STEP: FETCH DISTANCE MATRIX ---
      let trafficContext = "";
      if (ENABLE_DISTANCE_MATRIX) {
          setGeocodingStatus('Fetching real-world traffic data...');
          
          // Prepare locations list
          const allLocations: NamedLocation[] = [
             { id: 'driver', name: `Driver (${vehicleData.driverName})`, coordinates: verifiedDriver?.coordinates || updatedJob.coordinates! }, // Fallback logic safe here as flow would return if driver failed
             ...updatedCleaners.map(c => ({ id: c.id, name: c.name || 'Cleaner', coordinates: c.coordinates! })),
             { id: 'job', name: 'Job Site', coordinates: updatedJob.coordinates! }
          ];

          try {
             trafficContext = await calculateDistanceMatrix(allLocations);
             if (!trafficContext) {
                 console.warn("Distance Matrix returned empty. Falling back to AI guessing.");
             }
          } catch (e) {
             console.warn("Distance Matrix failed. Falling back to AI guessing.", e);
          }
      }
      // ---------------------------------------

      setGeocodingStatus('Gemini 3 Pro is optimizing route...');
      
      // 3. Generate Route & Info (Parallel)
      const [plan, locInfo] = await Promise.all([
        generateRoutePlan(updatedJob, updatedCleaners, vehicleData, weatherCond, trafficContext),
        verifyLocationDetails(job.address)
      ]);
      
      setRoutePlan(plan);
      setLocationInfo(locInfo);
      setGeocodingStatus('');
    } catch (error: any) {
      console.error("Failed to generate route:", error);
      setGlobalError("The route optimization process encountered an issue. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleClear = () => {
    if (window.confirm("Are you sure you want to clear all fields?")) {
        setRoutePlan(null);
        setLocationInfo(null);
        setVerifiedJob(null);
        setVerifiedDriver(null);
        setVerifiedCleaners([]);
        setGeocodingErrors({});
        setGeocodingStatus('');
        setGlobalError(null);
        
        // Reset inputs
        setJobSite({ address: '', arrivalTime: '07:00', buildingName: '' });
        setCleaners([
            { id: '1', name: '', address: '' },
            { id: '2', name: '', address: '' },
            { id: '3', name: '', address: '' },
        ]);
        setVehicle({ capacity: 4, driverName: '', driverAddress: '' });
        setWeather('Clear');

        return true; 
    }
    return false;
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 shadow-sm z-20 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="bg-blue-600 p-1.5 rounded-lg">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-white">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" />
                </svg>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-gray-900">CleanRoute Optimizer</h1>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium text-blue-600 bg-blue-50 px-3 py-1.5 rounded-full border border-blue-100">
             <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z"/></svg>
            <span>Powered by Gemini 3 Pro</span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl mx-auto w-full p-4 sm:p-6 lg:p-8 flex flex-col md:flex-row gap-6 h-[calc(100vh-4rem)] print:h-auto print:block">
        {/* Left Panel: Inputs */}
        <aside className="w-full md:w-2/5 lg:w-1/3 flex-shrink-0 h-full print:hidden">
          <InputForm 
            jobSite={jobSite} setJobSite={setJobSite}
            cleaners={cleaners} setCleaners={setCleaners}
            vehicle={vehicle} setVehicle={setVehicle}
            weather={weather} setWeather={setWeather}
            onGenerate={triggerGenerate}
            onClear={handleClear} 
            isGenerating={isGenerating}
            geocodingErrors={geocodingErrors}
            geocodingStatus={geocodingStatus}
          />
        </aside>

        {/* Right Panel: Results */}
        <section className="w-full md:w-3/5 lg:w-2/3 h-full flex flex-col print:w-full print:h-auto">
          <ResultsPanel 
            routePlan={routePlan} 
            locationInfo={locationInfo} 
            isLoading={isGenerating}
            loadingStatus={geocodingStatus}
            verifiedJob={verifiedJob}
            verifiedDriver={verifiedDriver}
            verifiedCleaners={verifiedCleaners}
            error={globalError}
            onRetry={() => {
                setGlobalError(null);
                triggerGenerate();
            }}
          />
        </section>
      </main>

      <div className="print:hidden">
         <ChatAssistant 
            jobSite={jobSite} setJobSite={setJobSite}
            cleaners={cleaners} setCleaners={setCleaners}
            vehicle={vehicle} setVehicle={setVehicle}
            weather={weather} setWeather={setWeather}
            onGenerate={triggerGenerate}
         />
      </div>
    </div>
  );
};

export default App;