import React, { useState, useEffect } from 'react';
import { Cleaner, JobSite, Vehicle } from '../types';

interface InputFormProps {
  jobSite: JobSite;
  setJobSite: (job: JobSite) => void;
  cleaners: Cleaner[];
  setCleaners: (cleaners: Cleaner[]) => void;
  vehicle: Vehicle;
  setVehicle: (vehicle: Vehicle) => void;
  weather: string;
  setWeather: (weather: string) => void;
  onGenerate: () => void;
  onClear: () => boolean;
  isGenerating: boolean;
  geocodingErrors?: Record<string, string>;
  geocodingStatus?: string;
}

const HelperText: React.FC<{children: React.ReactNode}> = ({ children }) => (
    <p className="text-xs text-gray-400 mt-1.5 ml-1 font-medium">{children}</p>
);

const ErrorText: React.FC<{children: React.ReactNode}> = ({ children }) => (
    <p className="text-xs text-red-500 mt-1.5 ml-1 font-bold flex items-center gap-1" role="alert">
      <svg className="w-3 h-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>
      {children}
    </p>
);

const ValidIcon = () => (
    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-green-500 pointer-events-none">
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
    </div>
);

const InputForm: React.FC<InputFormProps> = ({ 
    jobSite, setJobSite,
    cleaners, setCleaners,
    vehicle, setVehicle,
    weather, setWeather,
    onGenerate, onClear, isGenerating, geocodingErrors = {}, geocodingStatus 
}) => {
  const [formErrors, setFormErrors] = useState<Record<string, boolean>>({});

  const handleAddCleaner = () => {
    if (cleaners.length < 7) {
      setCleaners([...cleaners, { id: Date.now().toString(), name: '', address: '' }]);
    }
  };

  const handleRemoveCleaner = (id: string) => {
    setCleaners(cleaners.filter(c => c.id !== id));
  };

  const handleCleanerChange = (id: string, field: keyof Cleaner, value: string) => {
    setCleaners(cleaners.map(c => c.id === id ? { ...c, [field]: value } : c));
  };

  const validate = () => {
    const newErrors: Record<string, boolean> = {};
    if (!jobSite.address) newErrors['jobAddress'] = true;
    if (!vehicle.driverName) newErrors['driverName'] = true;
    if (!vehicle.driverAddress) newErrors['driverAddress'] = true;
    
    cleaners.forEach(c => {
      if (c.name && !c.address) newErrors[`cleanerAddr_${c.id}`] = true;
      if (!c.name && c.address) newErrors[`cleanerName_${c.id}`] = true;
    });

    const activeCleaners = cleaners.filter(c => c.name && c.address);

    setFormErrors(newErrors);
    return Object.keys(newErrors).length === 0 && activeCleaners.length > 0;
  };

  const handleSubmit = () => {
    if (validate()) {
      onGenerate();
    }
  };

  const handleLoadDemo = () => {
    setJobSite({
        address: '875 N Michigan Ave, Chicago, IL 60611',
        arrivalTime: '07:00',
        buildingName: 'Magnificent Mile Office'
    });
    setVehicle({
        capacity: 6,
        driverName: 'Maria Rodriguez',
        driverAddress: '2847 N Sacramento Ave, Chicago, IL 60618'
    });
    setCleaners([
        { id: '1', name: 'James Chen', address: '3421 W Diversey Ave, Chicago, IL 60647' },
        { id: '2', name: 'Sarah Johnson', address: '1834 W Cortland St, Chicago, IL 60622' },
        { id: '3', name: 'Miguel Santos', address: '2156 W Fullerton Ave, Chicago, IL 60647' },
        { id: '4', name: 'Lisa Patterson', address: '4521 N Kedzie Ave, Chicago, IL 60625' },
        { id: '5', name: 'Robert Kim', address: '3812 N Ashland Ave, Chicago, IL 60613' }
    ]);
    setWeather('Rain'); 
    setFormErrors({});
  };

  // Reusable styles
  const labelStyle = "block text-sm font-semibold text-gray-700 mb-1.5";
  const inputStyle = (hasError: boolean, hasValue: boolean) => `
    w-full px-4 py-3 rounded-xl border text-gray-900 placeholder-gray-400 
    transition-all duration-200 outline-none
    ${hasError 
      ? 'bg-red-50 border-red-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10' 
      : hasValue 
        ? 'bg-white border-green-500/50 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10'
        : 'bg-gray-50 border-gray-200 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 hover:bg-gray-100 focus:hover:bg-white'
    }
  `;
  const sectionHeaderStyle = "text-xs font-bold text-blue-600 uppercase tracking-widest mb-4 pb-2 border-b border-gray-100 flex justify-between items-center";

  return (
    <div className="bg-white p-6 md:p-8 rounded-2xl shadow-xl border border-gray-100 h-full overflow-y-auto print:hidden">
      <h2 className="text-2xl font-extrabold text-gray-900 mb-8 tracking-tight">Route Parameters</h2>

      {/* Job Site */}
      <section className="mb-8" aria-label="Job Details Section">
        <div className={sectionHeaderStyle}>
            <span>Job Details</span>
            <button
                type="button"
                onClick={handleLoadDemo}
                disabled={isGenerating}
                className="text-[10px] font-bold bg-green-50 text-green-600 border border-green-100 px-2.5 py-1.5 rounded-md cursor-pointer hover:bg-green-100 transition-colors uppercase tracking-wide disabled:opacity-50 disabled:cursor-not-allowed"
                aria-label="Load Demo Data"
            >
                Load Demo
            </button>
        </div>
        <div className="space-y-5">
          <div>
            <label htmlFor="jobAddress" className={labelStyle}>Destination Address</label>
            <div className="relative">
                <input
                    id="jobAddress"
                    type="text"
                    placeholder="e.g. 123 Main St, City, State ZIP"
                    value={jobSite.address}
                    onChange={(e) => setJobSite({ ...jobSite, address: e.target.value })}
                    className={inputStyle(!!formErrors['jobAddress'] || !!geocodingErrors['jobAddress'], !!jobSite.address)}
                    disabled={isGenerating}
                    aria-invalid={!!formErrors['jobAddress']}
                />
                {!formErrors['jobAddress'] && jobSite.address && <ValidIcon />}
            </div>
            {geocodingErrors['jobAddress'] 
              ? <ErrorText>{geocodingErrors['jobAddress']}</ErrorText>
              : <HelperText>Example: 123 Oak St, Chicago, IL 60601</HelperText>
            }
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label htmlFor="arrivalTime" className={labelStyle}>Arrival Time</label>
              <input
                id="arrivalTime"
                type="time"
                value={jobSite.arrivalTime}
                onChange={(e) => setJobSite({ ...jobSite, arrivalTime: e.target.value })}
                className={inputStyle(false, true)}
                disabled={isGenerating}
              />
            </div>
            <div>
               <label htmlFor="weather" className={labelStyle}>Current Conditions</label>
               <select
                 id="weather"
                 value={weather}
                 onChange={(e) => setWeather(e.target.value)}
                 className={`${inputStyle(false, true)} appearance-none cursor-pointer`}
                 disabled={isGenerating}
               >
                 <option value="Clear">☀️ Clear</option>
                 <option value="Rain">🌧️ Rain (Slower)</option>
                 <option value="Snow">❄️ Snow (Caution)</option>
                 <option value="Ice">🧊 Icy (Extreme)</option>
               </select>
               <HelperText>Simulate weather impact</HelperText>
            </div>
          </div>
        </div>
      </section>

      {/* Cleaners */}
      <section className="mb-8" aria-label="Crew Members Section">
        <div className={sectionHeaderStyle}>
          <span>Cleaners</span>
          <span className="text-[10px] font-medium bg-blue-50 text-blue-600 px-2 py-1 rounded-full">{cleaners.length}/7 Cleaners</span>
        </div>
        <div className="space-y-4">
          {cleaners.map((cleaner, index) => (
            <div key={cleaner.id} className="group relative bg-white p-1 rounded-lg transition-colors">
               <div className="flex gap-3 items-start">
                  <div className="flex-shrink-0 mt-4 text-gray-400 text-xs font-bold w-4">{index + 1}.</div>
                  <div className="flex-1 space-y-3">
                    <div className="relative">
                        <input
                            type="text"
                            placeholder="Cleaner Name"
                            value={cleaner.name}
                            onChange={(e) => handleCleanerChange(cleaner.id, 'name', e.target.value)}
                            className={inputStyle(!!formErrors[`cleanerName_${cleaner.id}`], !!cleaner.name)}
                            disabled={isGenerating}
                            aria-label={`Cleaner ${index + 1} Name`}
                        />
                        {cleaner.name && <ValidIcon />}
                    </div>
                    <div className="relative">
                        <input
                            type="text"
                            placeholder="Home Address"
                            value={cleaner.address}
                            onChange={(e) => handleCleanerChange(cleaner.id, 'address', e.target.value)}
                            className={inputStyle(!!formErrors[`cleanerAddr_${cleaner.id}`] || !!geocodingErrors[`cleanerAddr_${cleaner.id}`], !!cleaner.address)}
                            disabled={isGenerating}
                            aria-label={`Cleaner ${index + 1} Address`}
                        />
                        {cleaner.address && !geocodingErrors[`cleanerAddr_${cleaner.id}`] && <ValidIcon />}
                    </div>
                    {geocodingErrors[`cleanerAddr_${cleaner.id}`] && (
                       <ErrorText>{geocodingErrors[`cleanerAddr_${cleaner.id}`]}</ErrorText>
                    )}
                  </div>
                  <button
                    onClick={() => handleRemoveCleaner(cleaner.id)}
                    className="mt-3 text-gray-300 hover:text-red-500 p-2 hover:bg-red-50 rounded-lg transition-all disabled:opacity-50"
                    aria-label={`Remove cleaner ${index + 1}`}
                    disabled={isGenerating}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
               </div>
               {index < cleaners.length - 1 && <div className="h-px bg-gray-100 mt-5 mx-2" />}
            </div>
          ))}
          
          <button
            onClick={handleAddCleaner}
            disabled={cleaners.length >= 7 || isGenerating}
            title={cleaners.length >= 7 ? "Maximum 7 cleaners per route" : "Add another cleaner"}
            className={`w-full py-3.5 border-2 border-dashed rounded-xl text-sm font-semibold flex items-center justify-center gap-2 mt-4 transition-all
              ${cleaners.length >= 7 || isGenerating
                ? 'border-gray-100 text-gray-300 cursor-not-allowed bg-gray-50' 
                : 'border-gray-200 text-gray-500 hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50'}`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-4 h-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            Add Cleaner
          </button>
        </div>
      </section>

      {/* Vehicle */}
      <section className="mb-8" aria-label="Vehicle Details Section">
        <div className={sectionHeaderStyle}>Vehicle & Driver</div>
        <div className="space-y-5">
          <div>
            <label htmlFor="capacity" className={labelStyle}>Vehicle Capacity</label>
            <div className="relative">
              <select
                id="capacity"
                value={vehicle.capacity}
                onChange={(e) => setVehicle({ ...vehicle, capacity: parseInt(e.target.value) })}
                className={`${inputStyle(false, true)} appearance-none cursor-pointer`}
                disabled={isGenerating}
              >
                <option value={3}>3 Passengers + Driver</option>
                <option value={4}>4 Passengers + Driver</option>
                <option value={5}>5 Passengers + Driver</option>
                <option value={6}>6 Passengers + Driver</option>
              </select>
              <div className="absolute inset-y-0 right-0 flex items-center px-4 pointer-events-none text-gray-500">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
              </div>
            </div>
          </div>
          <div>
            <label htmlFor="driverName" className={labelStyle}>Driver Name</label>
            <div className="relative">
                <input
                    id="driverName"
                    type="text"
                    placeholder="e.g. John Doe"
                    value={vehicle.driverName}
                    onChange={(e) => setVehicle({ ...vehicle, driverName: e.target.value })}
                    className={inputStyle(!!formErrors['driverName'], !!vehicle.driverName)}
                    disabled={isGenerating}
                />
                {vehicle.driverName && <ValidIcon />}
            </div>
          </div>
          <div>
            <label htmlFor="driverAddress" className={labelStyle}>Driver Start Location</label>
            <div className="relative">
                <input
                    id="driverAddress"
                    type="text"
                    placeholder="Home Address or Depot"
                    value={vehicle.driverAddress}
                    onChange={(e) => setVehicle({ ...vehicle, driverAddress: e.target.value })}
                    className={inputStyle(!!formErrors['driverAddress'], !!vehicle.driverAddress)}
                    disabled={isGenerating}
                />
                {vehicle.driverAddress && <ValidIcon />}
            </div>
          </div>
        </div>
      </section>

      {/* Preview Card */}
      <div className="bg-gradient-to-br from-gray-50 to-gray-100 rounded-xl p-5 border border-gray-200 mb-6 shadow-inner">
          <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 flex items-center gap-2">
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 9h-2V7h2v5zm0 4h-2v-2h2v2z"/></svg>
            Trip Summary
          </h3>
          <div className="space-y-2.5">
             <div className="flex justify-between items-baseline text-sm">
                <span className="text-gray-500 font-medium">Destination</span>
                <span className="font-semibold text-gray-900 text-right truncate ml-4 flex-1" title={jobSite.address}>
                  {jobSite.address || <span className="text-gray-300 italic font-normal">Not set</span>}
                </span>
             </div>
             <div className="flex justify-between items-baseline text-sm">
                <span className="text-gray-500 font-medium">Arrival Time</span>
                <span className="font-semibold text-gray-900">{jobSite.arrivalTime}</span>
             </div>
             <div className="flex justify-between items-baseline text-sm">
                <span className="text-gray-500 font-medium">Conditions</span>
                <span className={`font-semibold ${weather !== 'Clear' ? 'text-blue-600' : 'text-gray-900'}`}>{weather}</span>
             </div>
          </div>
      </div>

      {/* Actions */}
      <div className="flex flex-col gap-3 sticky bottom-0 bg-white/95 backdrop-blur pt-6 border-t border-gray-100 mt-auto pb-2">
        <button
          onClick={handleSubmit}
          disabled={isGenerating}
          className={`w-full py-4 px-6 rounded-xl text-white font-bold text-lg shadow-lg shadow-blue-500/30 transition-all flex justify-center items-center gap-3 transform active:scale-[0.98]
            ${isGenerating 
              ? 'bg-blue-400 cursor-not-allowed shadow-none' 
              : 'bg-blue-600 hover:bg-blue-700 hover:shadow-xl hover:-translate-y-0.5'}`}
        >
          {isGenerating ? (
            <>
               <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
               {geocodingStatus || 'Optimizing...'}
            </>
          ) : 'Generate Route'}
        </button>
        <button
          onClick={onClear}
          disabled={isGenerating}
          className="w-full py-3 px-4 rounded-xl border border-gray-200 text-gray-500 font-semibold hover:bg-gray-50 hover:text-gray-700 transition-colors text-sm"
        >
          Clear All Fields
        </button>
      </div>
    </div>
  );
};

export default InputForm;