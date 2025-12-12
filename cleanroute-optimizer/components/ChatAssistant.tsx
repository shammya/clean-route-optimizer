import React, { useState, useRef, useEffect, Dispatch, SetStateAction } from 'react';
import { GoogleGenAI, FunctionDeclaration, Type } from "@google/genai";
import { Cleaner, JobSite, Vehicle } from '../types';

interface ChatAssistantProps {
  jobSite: JobSite;
  setJobSite: Dispatch<SetStateAction<JobSite>>;
  cleaners: Cleaner[];
  setCleaners: Dispatch<SetStateAction<Cleaner[]>>;
  vehicle: Vehicle;
  setVehicle: Dispatch<SetStateAction<Vehicle>>;
  weather: string;
  setWeather: (weather: string) => void;
  onGenerate: () => void;
}

interface Message {
  role: 'user' | 'model';
  text: string;
}

// Helper to ensure time is compatible with <input type="time"> (HH:mm)
const normalizeTime = (input: string): string => {
    if (!input) return '';
    const clean = input.trim().toLowerCase();
    
    // Already correct format HH:mm
    if (/^\d{2}:\d{2}$/.test(clean)) return clean;
    
    // Fix H:mm -> 0H:mm
    if (/^\d{1}:\d{2}$/.test(clean)) return `0${clean}`;

    // Parse 12-hour format (e.g., 2:30pm, 5:00 PM)
    const match = clean.match(/(\d{1,2})[:.](\d{2})\s*(a|p|am|pm)?/);
    if (match) {
        let [_, hStr, mStr, meridian] = match;
        let hours = parseInt(hStr, 10);
        
        if (meridian) {
            const isPM = meridian.startsWith('p');
            if (isPM && hours < 12) hours += 12;
            if (!isPM && hours === 12) hours = 0;
        }
        
        return `${hours.toString().padStart(2, '0')}:${mStr}`;
    }
    
    return input;
};

const ChatAssistant: React.FC<ChatAssistantProps> = ({
  jobSite, setJobSite,
  cleaners, setCleaners,
  vehicle, setVehicle,
  weather, setWeather,
  onGenerate
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    { role: 'model', text: 'Hi! I can help you set up your route.\n\nTo get started, I need:\n1. **Job Site Address**\n2. **Driver Start Location**\n3. **Cleaner Addresses**\n\nWhat is the destination address for the job?' }
  ]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatSessionRef = useRef<any>(null);

  // Scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  // Tool Definitions
  const tools: FunctionDeclaration[] = [
    {
      name: 'updateJobDetails',
      description: 'Update the job site destination address and arrival time.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          address: { type: Type.STRING, description: 'The full address of the job site.' },
          arrivalTime: { type: Type.STRING, description: 'Target arrival time in 24-hour format (HH:mm). Example: 13:30 for 1:30 PM.' },
        },
        required: ['address']
      }
    },
    {
      name: 'addCleaner',
      description: 'Add a new cleaner to the pickup list.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Name of the cleaner.' },
          address: { type: Type.STRING, description: 'Home address of the cleaner.' },
        },
        required: ['name', 'address']
      }
    },
    {
      name: 'updateDriver',
      description: 'Update the driver and vehicle information.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          driverName: { type: Type.STRING },
          driverAddress: { type: Type.STRING, description: 'Start location of the driver.' },
          capacity: { type: Type.NUMBER, description: 'Passenger capacity (excluding driver).' },
        },
        required: ['driverName', 'driverAddress']
      }
    },
    {
      name: 'setWeather',
      description: 'Set the current weather condition.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          condition: { type: Type.STRING, enum: ['Clear', 'Rain', 'Snow', 'Ice'] },
        },
        required: ['condition']
      }
    },
    {
      name: 'generateRoute',
      description: 'Trigger the route optimization process when all data is ready.',
      parameters: {
        type: Type.OBJECT,
        properties: {},
      }
    }
  ];

  // Initialize Chat
  useEffect(() => {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    chatSessionRef.current = ai.chats.create({
      model: "gemini-2.5-flash",
      config: {
        systemInstruction: `You are a helpful logistics assistant for CleanRoute Optimizer. 
        Your goal is to help the user fill out the routing form.
        
        The form requires:
        1. Job Site Address & Arrival Time
        2. Driver Name & Start Address
        3. At least one Cleaner (Name & Address)
        
        Use the provided tools to update the form as the user provides information.
        ALWAYS check the "Current Form State" provided in the user message to see what is missing.
        Ask specifically for missing fields. 
        
        FORMATTING RULES:
        - Use **bold** for key terms like addresses or names.
        - Use numbered lists or bullet points when listing missing items.
        - Put lists on separate lines.
        
        CRITICAL: When updating arrival time, convert it to 24-hour HH:mm format (e.g., use "14:00" for 2 PM).

        Once the form looks complete (has job, driver, and cleaners), offer to generate the route.
        If the user agrees, call the 'generateRoute' tool.
        
        Be concise, friendly, and professional.`,
        tools: [{ functionDeclarations: tools }],
      }
    });
  }, []); // Run once on mount

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputText.trim() || isLoading || !chatSessionRef.current) return;

    const userMsg = inputText;
    setInputText('');
    setMessages(prev => [...prev, { role: 'user', text: userMsg }]);
    setIsLoading(true);

    try {
      // Inject current state context invisibly
      const stateContext = JSON.stringify({
         jobSite: { address: jobSite.address, arrivalTime: jobSite.arrivalTime },
         driver: { name: vehicle.driverName, address: vehicle.driverAddress, capacity: vehicle.capacity },
         cleaners: cleaners.map(c => ({ name: c.name, address: c.address })),
         weather
      });
      
      const fullPrompt = `User said: "${userMsg}"\n\n[SYSTEM CONTEXT: Current Form State = ${stateContext}]`;
      
      let response = await chatSessionRef.current.sendMessage({ message: fullPrompt });
      
      // Loop to handle potential multiple tool calls in one turn (multi-turn logic)
      while (response.functionCalls && response.functionCalls.length > 0) {
        const parts = [];
        
        for (const call of response.functionCalls) {
            const args = call.args as any;
            let result = { status: 'ok' };

            // Execute Tool locally
            if (call.name === 'updateJobDetails') {
                const normalizedTime = args.arrivalTime ? normalizeTime(args.arrivalTime) : undefined;
                setJobSite(prev => ({ 
                    ...prev, 
                    address: args.address || prev.address, 
                    arrivalTime: normalizedTime || prev.arrivalTime 
                }));
                result = { status: 'updated job details' };
            } else if (call.name === 'addCleaner') {
                // Use functional update to ensure we don't overwrite previous adds in the same loop
                setCleaners(prev => {
                    const emptySlot = prev.find(c => !c.name && !c.address);
                    if (emptySlot) {
                        return prev.map(c => c.id === emptySlot.id ? { ...c, name: args.name, address: args.address } : c);
                    } else {
                        // Use random suffix to avoid ID collision in tight loops
                        return [...prev, { id: Date.now().toString() + Math.random().toString().slice(2,5), name: args.name, address: args.address }];
                    }
                });
                result = { status: 'added cleaner' };
            } else if (call.name === 'updateDriver') {
                setVehicle(prev => ({ 
                    ...prev, 
                    driverName: args.driverName || prev.driverName, 
                    driverAddress: args.driverAddress || prev.driverAddress, 
                    capacity: args.capacity || prev.capacity 
                }));
                result = { status: 'updated driver info' };
            } else if (call.name === 'setWeather') {
                setWeather(args.condition);
                result = { status: 'updated weather' };
            } else if (call.name === 'generateRoute') {
                onGenerate();
                result = { status: 'route generation started' };
            }

            // Construct part for this function response
            parts.push({
                functionResponse: {
                    id: call.id,
                    name: call.name,
                    response: { result }
                }
            });
        }

        // Send tool results back to model using proper Part structure in 'message'
        response = await chatSessionRef.current.sendMessage({
            message: parts
        });
      }

      const modelText = response.text;
      if (modelText) {
         setMessages(prev => [...prev, { role: 'model', text: modelText }]);
      }

    } catch (error) {
      console.error("Chat error:", error);
      setMessages(prev => [...prev, { role: 'model', text: "Sorry, I encountered an error processing that. Please try again." }]);
    } finally {
      setIsLoading(false);
    }
  };

  // Basic Markdown Renderer
  const renderMessageText = (text: string) => {
    const lines = text.split('\n');
    return (
        <div className="space-y-1">
            {lines.map((line, i) => {
                const trimmed = line.trim();
                if (!trimmed) return <div key={i} className="h-1" />;
                
                // Detect Lists
                const isBullet = trimmed.startsWith('* ') || trimmed.startsWith('- ');
                const isNumber = /^\d+\.\s/.test(trimmed);
                
                let content = trimmed;
                if (isBullet) content = trimmed.substring(2);
                if (isNumber) content = trimmed.replace(/^\d+\.\s/, '');
                
                // Parse Bold **text**
                const parts = content.split(/(\*\*.*?\*\*)/);
                const children = parts.map((part, j) => {
                    if (part.startsWith('**') && part.endsWith('**')) {
                        return <strong key={j} className="font-bold text-gray-900">{part.slice(2, -2)}</strong>;
                    }
                    return part;
                });
                
                if (isBullet || isNumber) {
                    return (
                        <div key={i} className="flex gap-2 ml-1">
                             <span className="opacity-70 flex-shrink-0 font-medium text-xs mt-1">{isNumber ? (trimmed.match(/^\d+\./)?.[0]) : '•'}</span>
                             <span>{children}</span>
                        </div>
                    );
                }
                
                return <div key={i}>{children}</div>;
            })}
        </div>
    );
  };

  return (
    <>
      {/* FAB */}
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className={`fixed bottom-6 right-6 p-4 rounded-full shadow-lg transition-all z-50 flex items-center gap-2 ${isOpen ? 'bg-red-500 rotate-45' : 'bg-blue-600 hover:scale-105'}`}
      >
        {isOpen ? (
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="white" className="w-6 h-6">
               <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
        ) : (
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="white" className="w-6 h-6">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
            </svg>
        )}
      </button>

      {/* Chat Window */}
      {isOpen && (
        <div className="fixed bottom-24 right-6 w-96 h-[500px] max-h-[80vh] max-w-[90vw] bg-white rounded-2xl shadow-2xl border border-gray-200 z-50 flex flex-col overflow-hidden animate-[slideUp_0.3s_ease-out]">
            <style>{`@keyframes slideUp { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }`}</style>
            
            {/* Header */}
            <div className="bg-blue-600 p-4 text-white flex justify-between items-center flex-shrink-0">
                <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                    <h3 className="font-bold">AI Dispatch Assistant</h3>
                </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 bg-gray-50 space-y-4 scroll-smooth">
                {messages.map((msg, idx) => (
                    <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
                            msg.role === 'user' 
                            ? 'bg-blue-600 text-white rounded-br-none' 
                            : 'bg-white text-gray-700 border border-gray-100 rounded-bl-none'
                        }`}>
                            {renderMessageText(msg.text)}
                        </div>
                    </div>
                ))}
                {isLoading && (
                     <div className="flex justify-start">
                        <div className="bg-white rounded-2xl rounded-bl-none px-4 py-3 border border-gray-100 shadow-sm flex gap-1">
                            <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" />
                            <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce delay-75" />
                            <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce delay-150" />
                        </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <form onSubmit={handleSendMessage} className="p-3 bg-white border-t border-gray-100 flex gap-2 flex-shrink-0">
                <input
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder="Type details here..."
                    className="flex-1 bg-gray-50 border-gray-200 rounded-xl px-4 py-2 text-sm focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                />
                <button 
                    type="submit" 
                    disabled={!inputText.trim() || isLoading}
                    className="bg-blue-600 text-white p-2 rounded-xl hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                        <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
                    </svg>
                </button>
            </form>
        </div>
      )}
    </>
  );
};

export default ChatAssistant;