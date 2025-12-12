import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';

const LiveAssistant: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  
  const containerRef = useRef<HTMLDivElement>(null);
  
  // Refs for cleanup
  const activeSessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);

  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

  // Helper: Create PCM Blob
  const createBlob = (data: Float32Array) => {
    const l = data.length;
    const int16 = new Int16Array(l);
    for (let i = 0; i < l; i++) {
      int16[i] = data[i] * 32768;
    }
    const bytes = new Uint8Array(int16.buffer);
    let binary = '';
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const b64 = btoa(binary);
    
    return {
      data: b64,
      mimeType: 'audio/pcm;rate=16000',
    };
  };

  // Helper: Decode Audio
  const decodeAudioData = async (
    base64Data: string, 
    ctx: AudioContext
  ): Promise<AudioBuffer> => {
    const binaryString = atob(base64Data);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    const dataInt16 = new Int16Array(bytes.buffer);
    const numChannels = 1;
    const sampleRate = 24000;
    const frameCount = dataInt16.length;
    const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);
    const channelData = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
        channelData[i] = dataInt16[i] / 32768.0;
    }
    return buffer;
  };

  const cleanup = async () => {
    // 1. Stop Microphone Stream
    if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
    }

    // 2. Disconnect Audio Nodes
    if (sourceRef.current) {
        sourceRef.current.disconnect();
        sourceRef.current = null;
    }
    if (processorRef.current) {
        processorRef.current.disconnect();
        processorRef.current = null;
    }

    // 3. Close Session
    if (activeSessionRef.current) {
        try {
            activeSessionRef.current.close();
        } catch (e) {
            console.warn("Error closing session:", e);
        }
        activeSessionRef.current = null;
    }

    // 4. Close Audio Contexts safely
    try {
        if (inputAudioContextRef.current && inputAudioContextRef.current.state !== 'closed') {
            await inputAudioContextRef.current.close();
        }
    } catch (e) { console.warn("Error closing input context:", e); }

    try {
        if (outputAudioContextRef.current && outputAudioContextRef.current.state !== 'closed') {
            await outputAudioContextRef.current.close();
        }
    } catch (e) { console.warn("Error closing output context:", e); }

    // 5. Clear Source Nodes
    sourcesRef.current.forEach(s => {
        try { s.stop(); } catch(e) {}
    });
    sourcesRef.current.clear();
    
    nextStartTimeRef.current = 0;
  };

  const stopSession = async () => {
      await cleanup();
      setIsActive(false);
      setLogs(prev => [...prev, "Session ended"]);
  };

  const startSession = async () => {
    if (isActive) return;
    setIsActive(true);
    setLogs(prev => [...prev, "Initializing session..."]);

    try {
      // Check for browser support
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Microphone access not supported in this environment (requires HTTPS).");
      }

      // Setup Audio Contexts
      const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      inputAudioContextRef.current = new AudioContext({ sampleRate: 16000 });
      outputAudioContextRef.current = new AudioContext({ sampleRate: 24000 });

      // Get Microphone Stream
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
      } catch (e: any) {
        if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError' || e.message?.includes('denied')) {
             throw new Error("Microphone permission denied. Please allow microphone access.");
        }
        throw e;
      }
      
      // Initialize Gemini Live Session
      const session = await ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          systemInstruction: 'You are a helpful carpool co-pilot. Keep responses concise and helpful for a driver.',
        },
        callbacks: {
          onopen: () => {
             setLogs(prev => [...prev, "Connected! Listening..."]);
             
             // Setup Input Stream Processing
             if (!inputAudioContextRef.current || !streamRef.current) return;
             
             const source = inputAudioContextRef.current.createMediaStreamSource(streamRef.current);
             const scriptProcessor = inputAudioContextRef.current.createScriptProcessor(4096, 1, 1);
             
             sourceRef.current = source;
             processorRef.current = scriptProcessor;

             scriptProcessor.onaudioprocess = (e) => {
               // Only send if we have an active session
               if (!activeSessionRef.current) return;
               
               const inputData = e.inputBuffer.getChannelData(0);
               const blob = createBlob(inputData);
               activeSessionRef.current.sendRealtimeInput({ media: blob });
             };
             
             source.connect(scriptProcessor);
             scriptProcessor.connect(inputAudioContextRef.current.destination);
          },
          onmessage: async (msg: LiveServerMessage) => {
            const base64Audio = msg.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
            if (base64Audio && outputAudioContextRef.current) {
               const ctx = outputAudioContextRef.current;
               if (ctx.state === 'closed') return;

               const buffer = await decodeAudioData(base64Audio, ctx);
               
               nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
               
               const source = ctx.createBufferSource();
               source.buffer = buffer;
               source.connect(ctx.destination);
               source.start(nextStartTimeRef.current);
               
               nextStartTimeRef.current += buffer.duration;
               sourcesRef.current.add(source);
               
               source.onended = () => sourcesRef.current.delete(source);
            }
            
            if (msg.serverContent?.interrupted) {
                setLogs(prev => [...prev, "Interrupted by user"]);
                sourcesRef.current.forEach(s => { try{s.stop()}catch(e){} });
                sourcesRef.current.clear();
                nextStartTimeRef.current = 0;
            }
          },
          onclose: () => {
             // Can happen if the server closes the connection
             setLogs(prev => [...prev, "Connection closed"]);
             // We don't call stopSession() here to avoid infinite loops if cleanup is tricky, 
             // but we update UI state.
             setIsActive(false);
          },
          onerror: (e) => {
             console.error("Session Error:", e);
             setLogs(prev => [...prev, "Connection error occurred"]);
             // Don't auto-close immediately to let user see error, but stop audio
             cleanup(); 
             setIsActive(false);
          }
        }
      });
      
      activeSessionRef.current = session;
      
    } catch (err: any) {
      console.error(err);
      setLogs(prev => [...prev, err.message || "Failed to start session"]);
      cleanup();
      setIsActive(false);
    }
  };

  // Scroll logs to bottom
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [logs]);

  // Clean up on unmount
  useEffect(() => {
      return () => {
          cleanup();
      };
  }, []);

  return (
    <>
      <button 
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 bg-blue-600 text-white p-4 rounded-full shadow-lg hover:bg-blue-700 hover:scale-105 transition-all z-50 flex items-center gap-2"
      >
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z" />
        </svg>
        <span className="font-semibold hidden md:inline">Voice Assistant</span>
      </button>

      {isOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[80vh]">
            <div className="bg-blue-600 p-4 flex justify-between items-center text-white">
              <h3 className="font-bold text-lg flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM7 9a1 1 0 100-2 1 1 0 000 2zm7-1a1 1 0 11-2 0 1 1 0 012 0zm-7.536 5.879a1 1 0 001.415 0 3 3 0 014.242 0 1 1 0 001.415-1.415 5 5 0 00-7.072 0 1 1 0 000 1.415z" clipRule="evenodd" />
                </svg>
                Co-Pilot Live
              </h3>
              <button onClick={() => { stopSession(); setIsOpen(false); }} className="hover:bg-blue-700 p-1 rounded">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            <div className="p-6 flex flex-col items-center flex-1 bg-gray-50 overflow-y-auto">
               <div className={`w-24 h-24 rounded-full flex items-center justify-center mb-6 transition-all duration-500 ${isActive ? 'bg-red-100 animate-pulse' : 'bg-gray-200'}`}>
                 <svg xmlns="http://www.w3.org/2000/svg" className={`h-12 w-12 ${isActive ? 'text-red-500' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                   <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                 </svg>
               </div>
               
               {!isActive ? (
                 <div className="text-center">
                   <p className="text-gray-600 mb-6">Click Start to talk to your AI Dispatcher.</p>
                   <button 
                     onClick={startSession}
                     className="bg-blue-600 text-white font-bold py-3 px-8 rounded-full shadow-lg hover:bg-blue-700 hover:shadow-xl transition-all"
                   >
                     Start Conversation
                   </button>
                 </div>
               ) : (
                 <div className="text-center w-full">
                   <p className="text-red-500 font-medium mb-4 animate-pulse">Live Session Active</p>
                   <button 
                     onClick={stopSession}
                     className="bg-white border-2 border-red-500 text-red-500 font-bold py-2 px-6 rounded-full hover:bg-red-50 transition-all mb-6"
                   >
                     End Call
                   </button>
                   
                   <div ref={containerRef} className="w-full bg-white rounded border p-2 h-32 overflow-y-auto text-left text-xs text-gray-500 font-mono">
                      {logs.map((log, i) => <div key={i}>{log}</div>)}
                   </div>
                 </div>
               )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default LiveAssistant;