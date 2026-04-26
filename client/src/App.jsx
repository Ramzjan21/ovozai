import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mic, Square, Download, Settings, Loader2, Globe, Cpu, Languages, Volume2, Trash2, ChevronDown, Zap } from 'lucide-react';

const TRANSLATE_URL = 'http://localhost:5000/translate';

// Audio sifatini yaxshilash uchun bandpass filter yaratish
function createAudioProcessingChain(audioContext, source) {
  // 1. High-pass filter — past chastotali shovqinlarni (shamol, guril) olib tashlash
  const highPass = audioContext.createBiquadFilter();
  highPass.type = 'highpass';
  highPass.frequency.value = 85;
  highPass.Q.value = 0.7;

  // 2. Low-pass filter — yuqori chastotali shovqinlarni (chiyillash) olib tashlash
  const lowPass = audioContext.createBiquadFilter();
  lowPass.type = 'lowpass';
  lowPass.frequency.value = 8000;
  lowPass.Q.value = 0.7;

  // 3. Peaking EQ — odam ovozi diapazonini kuchaytirish (1kHz-4kHz)
  const voiceBoost = audioContext.createBiquadFilter();
  voiceBoost.type = 'peaking';
  voiceBoost.frequency.value = 2500;
  voiceBoost.gain.value = 4;
  voiceBoost.Q.value = 1.0;

  // 4. Compressor — ovoz balandligini tekislash (past va baland ovozlarni moslash)
  const compressor = audioContext.createDynamicsCompressor();
  compressor.threshold.value = -30;
  compressor.knee.value = 20;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.15;

  // 5. Gain — umumiy ovoz kuchini oshirish
  const gainNode = audioContext.createGain();
  gainNode.gain.value = 1.8;

  // Zanjir: source -> highPass -> lowPass -> voiceBoost -> compressor -> gain
  source.connect(highPass);
  highPass.connect(lowPass);
  lowPass.connect(voiceBoost);
  voiceBoost.connect(compressor);
  compressor.connect(gainNode);

  return gainNode;
}

function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [subtitles, setSubtitles] = useState([]);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  
  const [selectedLang, setSelectedLang] = useState('uz-UZ');
  const [engine, setEngine] = useState('google');
  const [showSettings, setShowSettings] = useState(false);
  
  const websocketRef = useRef(null);
  const audioContextRef = useRef(null);
  const streamRef = useRef(null);
  const processorRef = useRef(null);
  const sourceRef = useRef(null);
  const subtitlesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const analyserRef = useRef(null);
  const animFrameRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    subtitlesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [subtitles, interimText, scrollToBottom]);

  // Ovoz darajasini kuzatish (vizualizatsiya uchun)
  const startAudioLevelMonitor = useCallback((analyser) => {
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const update = () => {
      analyser.getByteFrequencyData(dataArray);
      const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
      setAudioLevel(avg / 255);
      animFrameRef.current = requestAnimationFrame(update);
    };
    update();
  }, []);

  const stopAudioLevelMonitor = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const fetchTranslation = async (text) => {
    const sourceLang = selectedLang.split('-')[0];
    try {
      const res = await fetch(TRANSLATE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, sourceLang }),
      });
      return await res.json();
    } catch (e) {
      const result = { uz: '', ru: '', en: '' };
      result[sourceLang] = text;
      return result;
    }
  };

  const startGoogleRecord = async () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("Sizning brauzeringiz Google Ovozli apisini qo'llab-quvvatlamaydi. Chrome ishlating.");
      return;
    }

    // Mikrofon oqimini ochib, audio monitoringni boshlash
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true }
      });
      streamRef.current = stream;
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      audioContextRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      src.connect(analyser);
      analyserRef.current = analyser;
      startAudioLevelMonitor(analyser);
    } catch (e) { /* monitoring ixtiyoriy */ }

    const recognition = new SpeechRecognition();
    recognition.lang = selectedLang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let finalTranscript = '';
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interim += event.results[i][0].transcript;
        }
      }
      setInterimText(interim);
      if (finalTranscript.trim().length > 0) {
        fetchTranslation(finalTranscript).then((translations) => {
          setSubtitles((prev) => [...prev, {
            uz: translations.uz || '',
            ru: translations.ru || '',
            en: translations.en || '',
            time: new Date().toLocaleTimeString()
          }]);
        });
      }
    };

    recognition.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setError("Xatolik yuz berdi: " + event.error);
        stopRecording();
      }
    };

    recognition.onend = () => {
      if (recognitionRef.current != null) {
        try { recognitionRef.current.start(); } catch(e) {}
      }
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      setIsRecording(true);
      setError('');
    } catch(e) {}
  };

  const startRecording = async () => {
    if (engine === 'google') {
      startGoogleRecord();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
          sampleRate: 16000,
          channelCount: 1
        }, 
        video: false 
      });
      
      audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      streamRef.current = stream;
      
      const source = audioContextRef.current.createMediaStreamSource(stream);
      
      // Audio sifat zanjiri
      const processedOutput = createAudioProcessingChain(audioContextRef.current, source);
      
      // Analyser — vizualizatsiya uchun
      const analyser = audioContextRef.current.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      processedOutput.connect(analyser);
      analyserRef.current = analyser;
      startAudioLevelMonitor(analyser);
      
      const processor = audioContextRef.current.createScriptProcessor(4096, 1, 1);
      processedOutput.connect(processor);
      processor.connect(audioContextRef.current.destination);
      
      websocketRef.current = new WebSocket('ws://localhost:5000');
      websocketRef.current.binaryType = 'arraybuffer';
      
      websocketRef.current.onopen = () => {
        setIsRecording(true);
        setError('');
        websocketRef.current.send(JSON.stringify({ type: 'config', language: selectedLang.split('-')[0] }));
      };

      websocketRef.current.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.text) {
            setSubtitles((prev) => [...prev, {
              uz: data.uz || '',
              ru: data.ru || '',
              en: data.en || '',
              time: new Date().toLocaleTimeString()
            }]);
          }
        } catch(e) {}
      };

      websocketRef.current.onerror = () => {
        setError("Backend server ulanishida xatolik. Server ishlayotganligini tekshiring.");
        stopRecording();
      };

      let audioChunks = [];
      let lastSendTime = Date.now();

      processor.onaudioprocess = (e) => {
        if (websocketRef.current?.readyState === WebSocket.OPEN) {
          const inputData = e.inputBuffer.getChannelData(0);
          
          // Shovqin eshigi — faqat ovoz bor bo'lsa yuborish
          let rms = 0;
          for (let i = 0; i < inputData.length; i++) rms += inputData[i] * inputData[i];
          rms = Math.sqrt(rms / inputData.length);
          
          if (rms > 0.008) {
            audioChunks.push(new Float32Array(inputData));
          }

          if (Date.now() - lastSendTime > 2000 && audioChunks.length > 0) { 
            const totalLength = audioChunks.reduce((acc, val) => acc + val.length, 0);
            const merged = new Float32Array(totalLength);
            let offset = 0;
            for (let chunk of audioChunks) {
              merged.set(chunk, offset);
              offset += chunk.length;
            }
            
            websocketRef.current.send(merged.buffer);
            
            const overlap = audioChunks.slice(-2);
            audioChunks = [...overlap];
            lastSendTime = Date.now();
          }
        }
      };
      
      processorRef.current = processor;
      sourceRef.current = source;
      
    } catch (err) {
      setError("Mikrofonga ulanishda xatolik yuz berdi. Mikrofon ruxsatini tekshiring.");
    }
  };

  const stopRecording = () => {
    stopAudioLevelMonitor();
    
    if (engine === 'google' && recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      rec.stop();
    }
    
    if (processorRef.current && sourceRef.current) {
      try { sourceRef.current.disconnect(); } catch(e) {}
      try { processorRef.current.disconnect(); } catch(e) {}
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(()=>{});
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
    }
    if (websocketRef.current) {
      websocketRef.current.close();
    }
    setIsRecording(false);
    setInterimText('');
  };

  const clearSubtitles = () => {
    setSubtitles([]);
  };

  const saveToTxt = () => {
    const lines = subtitles.map(sub => 
      `[${sub.time}]\n  UZ: ${sub.uz}\n  RU: ${sub.ru}\n  EN: ${sub.en}`
    ).join('\n\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `OvozAI_Subtitrlar_${new Date().toISOString().slice(0,10)}.txt`;
    link.click();
  };

  const langLabels = {
    uz: { flag: "UZ", name: "O'zbekcha", color: "text-indigo-400", border: "border-indigo-500/20", bg: "bg-indigo-500/8", dot: "bg-indigo-400" },
    ru: { flag: "RU", name: "Ruscha", color: "text-rose-400", border: "border-rose-500/20", bg: "bg-rose-500/8", dot: "bg-rose-400" },
    en: { flag: "EN", name: "Inglizcha", color: "text-emerald-400", border: "border-emerald-500/20", bg: "bg-emerald-500/8", dot: "bg-emerald-400" },
  };

  // Framer motion variantlari
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.08 } }
  };
  const itemVariants = {
    hidden: { opacity: 0, y: 20, scale: 0.98 },
    visible: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 200, damping: 20 } }
  };

  // Audio wave bars
  const WaveBars = () => (
    <div className="flex items-center justify-center gap-[3px] h-8">
      {[...Array(5)].map((_, i) => (
        <div
          key={i}
          className="wave-bar w-[3px] rounded-full bg-gradient-to-t from-primary to-accent"
          style={{ animationPlayState: isRecording ? 'running' : 'paused' }}
        />
      ))}
    </div>
  );

  return (
    <div className="relative min-h-screen text-gray-100 flex flex-col font-sans">
      
      {/* Dekorativ fon elementlari */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <motion.div 
          animate={{ x: [0, 30, 0], y: [0, -20, 0] }}
          transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
          className="absolute -top-40 -left-40 w-96 h-96 bg-primary/5 rounded-full blur-[100px]"
        />
        <motion.div 
          animate={{ x: [0, -20, 0], y: [0, 30, 0] }}
          transition={{ duration: 25, repeat: Infinity, ease: "linear" }}
          className="absolute -bottom-40 -right-40 w-96 h-96 bg-accent/5 rounded-full blur-[100px]"
        />
      </div>

      <div className="relative z-10 flex flex-col min-h-screen p-4 md:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
        
        {/* ===== HEADER ===== */}
        <motion.header 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className="flex justify-between items-center mb-6 lg:mb-8"
        >
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-primary via-accent to-primary bg-300% animate-gradient-x flex items-center justify-center shadow-glow">
                <Mic className="text-white w-5 h-5" />
              </div>
              {isRecording && (
                <motion.div 
                  animate={{ scale: [1, 1.5, 1], opacity: [0.6, 0, 0.6] }}
                  transition={{ duration: 2, repeat: Infinity }}
                  className="absolute inset-0 rounded-2xl border border-primary/50"
                />
              )}
            </div>
            <div>
              <h1 className="text-gradient text-xl md:text-2xl font-extrabold tracking-tight leading-none">OvozAI</h1>
              <p className="text-[11px] text-gray-500 font-medium flex items-center gap-1 mt-0.5">
                <Languages className="w-3 h-3" /> 3 tilli jonli subtitr
              </p>
            </div>
          </div>

          <div className="flex gap-2 items-center">
            {subtitles.length > 0 && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.8 }} 
                animate={{ opacity: 1, scale: 1 }}
                className="hidden md:flex items-center gap-1.5 text-[11px] text-gray-500 bg-white/5 px-3 py-1.5 rounded-full"
              >
                <Volume2 className="w-3 h-3" />
                {subtitles.length} ta subtitr
              </motion.div>
            )}
            <motion.button 
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => setShowSettings(!showSettings)}
              className={`p-2.5 rounded-xl border transition-all duration-200 ${
                showSettings 
                  ? 'bg-primary/10 border-primary/30 text-primary' 
                  : 'border-white/8 text-gray-400 hover:bg-white/5 hover:text-gray-200'
              }`}
            >
              <Settings className="w-[18px] h-[18px]" />
            </motion.button>
          </div>
        </motion.header>

        {/* ===== SETTINGS ===== */}
        <AnimatePresence>
          {showSettings && (
            <motion.div 
              initial={{ opacity: 0, height: 0, y: -8 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={{ opacity: 0, height: 0, y: -8 }}
              transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
              className="mb-6 overflow-hidden"
            >
              <div className="glass-panel p-5 rounded-2xl">
                <div className="grid md:grid-cols-2 gap-5">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider flex items-center gap-2">
                      <Cpu className="w-3.5 h-3.5 text-primary" /> Dvigatel
                    </label>
                    <div className="relative">
                      <select 
                        value={engine} 
                        onChange={(e) => setEngine(e.target.value)} 
                        disabled={isRecording}
                        className="w-full bg-white/[0.04] border border-white/8 rounded-xl px-4 py-3 pr-10 text-sm text-gray-200 outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/10 transition-all disabled:opacity-40 appearance-none cursor-pointer"
                      >
                        <option value="google">Google Web API — tez va aniq</option>
                        <option value="whisper">Whisper AI — lokal Python</option>
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider flex items-center gap-2">
                      <Globe className="w-3.5 h-3.5 text-accent" /> Manba til
                    </label>
                    <div className="relative">
                      <select 
                        value={selectedLang} 
                        onChange={(e) => setSelectedLang(e.target.value)} 
                        disabled={isRecording}
                        className="w-full bg-white/[0.04] border border-white/8 rounded-xl px-4 py-3 pr-10 text-sm text-gray-200 outline-none focus:border-accent/40 focus:ring-2 focus:ring-accent/10 transition-all disabled:opacity-40 appearance-none cursor-pointer"
                      >
                        <option value="uz-UZ">O'zbek tili</option>
                        <option value="en-US">English</option>
                        <option value="ru-RU">Русский</option>
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
                    </div>
                    <p className="text-[11px] text-gray-600 flex items-center gap-1">
                      <Zap className="w-3 h-3" /> Avtomatik 3 tilga tarjima
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ===== MAIN CONTENT ===== */}
        <main className="flex-1 flex flex-col lg:flex-row gap-5 lg:gap-6 min-h-0">
          
          {/* LEFT — Boshqaruv paneli */}
          <div className="w-full lg:w-72 xl:w-80 flex-shrink-0 flex flex-col gap-4">
            
            {/* Mikrofon tugmasi */}
            <motion.div 
              layout
              className="glass-panel rounded-2xl p-6 lg:p-8 flex flex-col items-center justify-center relative overflow-hidden"
            >
              {/* Fon glow effekti */}
              <motion.div 
                animate={{ 
                  opacity: isRecording ? [0.3, 0.6, 0.3] : 0,
                  scale: isRecording ? [1, 1.3, 1] : 0.8,
                }}
                transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                className="absolute w-48 h-48 bg-gradient-to-br from-primary/20 to-accent/20 blur-[60px] rounded-full"
              />

              <div className="relative z-10 flex flex-col items-center gap-5">
                
                {/* Audio darajasi ko'rsatkichi */}
                {isRecording && (
                  <motion.div 
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-col items-center gap-2"
                  >
                    <WaveBars />
                    <div className="w-32 h-1 rounded-full bg-white/10 overflow-hidden">
                      <motion.div 
                        className="h-full rounded-full bg-gradient-to-r from-primary to-accent"
                        animate={{ width: `${Math.max(audioLevel * 100, 5)}%` }}
                        transition={{ duration: 0.1 }}
                      />
                    </div>
                  </motion.div>
                )}

                {/* Asosiy tugma */}
                {!isRecording ? (
                  <motion.button 
                    whileHover={{ scale: 1.06 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={startRecording}
                    className="w-20 h-20 lg:w-24 lg:h-24 rounded-full bg-gradient-to-tr from-primary to-accent flex items-center justify-center shadow-glow group cursor-pointer relative"
                  >
                    <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-primary to-accent opacity-0 group-hover:opacity-100 blur-xl transition-opacity duration-500" />
                    <Mic className="w-8 h-8 lg:w-10 lg:h-10 text-white relative z-10 group-hover:scale-110 transition-transform duration-300" />
                  </motion.button>
                ) : (
                  <motion.button 
                    whileHover={{ scale: 1.06 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={stopRecording}
                    className="w-20 h-20 lg:w-24 lg:h-24 rounded-full bg-gradient-to-tr from-danger to-rose-400 flex items-center justify-center shadow-glow-red group cursor-pointer relative"
                  >
                    <motion.div 
                      animate={{ scale: [1, 1.4, 1], opacity: [0.4, 0, 0.4] }}
                      transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
                      className="absolute inset-0 border-2 border-rose-400/50 rounded-full"
                    />
                    <Square className="w-7 h-7 lg:w-8 lg:h-8 text-white fill-white relative z-10 group-hover:scale-90 transition-transform duration-300" />
                  </motion.button>
                )}

                <div className="text-center">
                  <h2 className="text-base lg:text-lg font-semibold text-white mb-0.5">
                    {isRecording ? "Eshitmoqdaman..." : "Tayyor"}
                  </h2>
                  <p className="text-xs text-gray-500 max-w-[180px] leading-relaxed">
                    {isRecording ? "Aniq gapiring — subtitr 3 tilda chiqadi" : "Mikrofonni bosib boshlang"}
                  </p>
                </div>
              </div>
            </motion.div>

            {/* Tugmalar */}
            <div className="flex gap-3">
              <button 
                onClick={saveToTxt} 
                disabled={subtitles.length === 0}
                className="glass-panel flex-1 p-3.5 rounded-xl flex items-center justify-center gap-2 text-sm font-medium text-gray-300 hover:bg-white/5 hover:text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed group cursor-pointer"
              >
                <Download className="w-4 h-4 text-gray-500 group-hover:text-primary transition-colors" />
                <span className="hidden lg:inline">Saqlash</span>
                <span className="lg:hidden">Saqlash</span>
              </button>
              <button 
                onClick={clearSubtitles} 
                disabled={subtitles.length === 0}
                className="glass-panel p-3.5 rounded-xl flex items-center justify-center gap-2 text-sm font-medium text-gray-300 hover:bg-red-500/10 hover:text-red-400 transition-all disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            
            {/* Xatolik */}
            <AnimatePresence>
              {error && (
                <motion.div 
                  initial={{ opacity: 0, y: 10, scale: 0.95 }} 
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.95 }}
                  className="bg-danger/10 border border-danger/20 text-red-400 p-3.5 rounded-xl text-xs text-center font-medium leading-relaxed"
                >
                  {error}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* RIGHT — 3 tilli subtitr oynasi */}
          <div className="flex-1 glass-panel rounded-2xl flex flex-col min-h-[400px] lg:min-h-0 overflow-hidden">
            
            {/* Sarlavha */}
            <div className="flex items-center gap-3 px-5 lg:px-6 pt-5 pb-4 border-b border-white/5 flex-shrink-0">
              <div className="flex items-center gap-2">
                <Languages className="w-4 h-4 text-gray-500" />
                <h3 className="text-sm font-semibold text-gray-300">Jonli Subtitr</h3>
              </div>
              
              <div className="ml-auto flex items-center gap-3">
                {isRecording && (
                  <motion.div 
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full uppercase tracking-wider"
                  >
                    <div className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" />
                    Jonli
                  </motion.div>
                )}
              </div>
            </div>

            {/* 3-til sarlavha tablitsi */}
            <div className="grid grid-cols-3 gap-2 px-5 lg:px-6 py-3 flex-shrink-0">
              {['uz', 'ru', 'en'].map((lang) => (
                <div key={lang} className={`flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase tracking-widest py-1.5 rounded-lg ${langLabels[lang].bg} ${langLabels[lang].color} border ${langLabels[lang].border}`}>
                  <div className={`w-1.5 h-1.5 rounded-full ${langLabels[lang].dot}`} />
                  {langLabels[lang].flag} — {langLabels[lang].name}
                </div>
              ))}
            </div>

            {/* Subtitrlar ro'yxati */}
            <div className="flex-1 overflow-y-auto px-5 lg:px-6 pb-5 space-y-2.5">
              {subtitles.length === 0 && !isRecording && (
                <div className="h-full flex flex-col items-center justify-center text-gray-600 gap-3 py-16">
                  <div className="w-16 h-16 rounded-2xl bg-white/[0.03] border border-white/5 flex items-center justify-center">
                    <Mic className="w-7 h-7 stroke-[1.5]" />
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-medium text-gray-400 mb-1">Subtitrlar kutilmoqda</p>
                    <p className="text-xs text-gray-600 max-w-[260px]">Mikrofonni bosing va gapiring — matn 3 tilda real vaqtda chiqadi</p>
                  </div>
                </div>
              )}

              <motion.div variants={containerVariants} initial="hidden" animate="visible">
                {subtitles.map((sub, index) => (
                  <motion.div 
                    variants={itemVariants}
                    key={index} 
                    className="bg-white/[0.02] border border-white/[0.04] rounded-xl p-3.5 hover-lift mb-2.5"
                  >
                    <div className="flex items-center gap-2 mb-2.5">
                      <span className="text-[10px] font-mono text-gray-600 bg-white/5 px-2 py-0.5 rounded-md">{sub.time}</span>
                      <div className="flex-1 h-px bg-gradient-to-r from-white/5 to-transparent" />
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      {['uz', 'ru', 'en'].map((lang) => (
                        <div key={lang} className={`rounded-lg p-2.5 ${langLabels[lang].bg} border ${langLabels[lang].border} transition-colors hover:bg-opacity-20`}>
                          <span className={`text-[9px] font-bold uppercase tracking-widest ${langLabels[lang].color} block mb-1 opacity-70`}>{langLabels[lang].flag}</span>
                          <p className="text-[13px] leading-relaxed text-gray-200">{sub[lang] || '—'}</p>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                ))}
              </motion.div>
              
              <AnimatePresence>
                {interimText && (
                  <motion.div 
                    initial={{ opacity: 0, y: 8 }} 
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    className="flex items-center gap-3 py-3 px-1"
                  >
                    <div className="flex-shrink-0">
                      <Loader2 className="w-4 h-4 animate-spin text-primary/60" />
                    </div>
                    <p className="text-sm leading-relaxed italic text-gray-500">{interimText}</p>
                  </motion.div>
                )}
              </AnimatePresence>

              <div ref={subtitlesEndRef} />
            </div>
          </div>

        </main>
      </div>
    </div>
  );
}

export default App;
