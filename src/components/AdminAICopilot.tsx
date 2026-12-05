import React, { useState, useRef, useEffect } from "react";
import { Sparkles, X, Send, Bot, User, CheckCircle2, AlertCircle, RefreshCw, Paperclip, ArrowRight } from "lucide-react";
import { Language, TranslationDict } from "../translations";
import { Product, Vehicle, Customer, Order, Booking, Expense } from "../types";
import { triggerDashboardRefresh } from "../hooks/useDashboardRefresh";

interface AdminAICopilotProps {
  lang: Language;
  t: TranslationDict;
  vehicles: Vehicle[];
  products: Product[];
  customers: Customer[];
  orders: Order[];
  bookings: Booking[];
  expenses: Expense[];
}

interface Message {
  id: string;
  sender: "user" | "ai";
  text: string;
  actionSummary?: {
    type: string;
    title: string;
    details: string;
  };
  timestamp: string;
}

export default function AdminAICopilot({
  lang,
  t,
  vehicles,
  products,
  customers,
  orders,
  bookings,
  expenses
}: AdminAICopilotProps) {
  const isBng = lang === "bn";
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "m1",
      sender: "ai",
      text: isBng
        ? "নমস্কার সুদীপ্ত দা! আমি আপনার অ্যাডমিন এআই কোপাইলট। যেকোনো স্টক, অর্ডার বা খরচ সম্পর্কে জানতে আমাকে জিজ্ঞেস করুন, কিংবা যেকোনো হোয়াটসঅ্যাপ মেসেজ বা স্পেক শিট এখানে পেস্ট করে সরাসরি ডাটাবেজে সেভ করুন।"
        : "Hello Sudipta Da! I am your Admin AI Copilot. Ask me anything about stock, orders, or expenses, or paste any WhatsApp message or spec sheet here to instantly save it to the database.",
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [isOpen, messages]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() || loading) return;

    const userText = input.trim();
    setInput("");
    const userMsgId = `u_${Date.now()}`;
    const newMsgTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    setMessages(prev => [...prev, { id: userMsgId, sender: "user", text: userText, timestamp: newMsgTime }]);
    setLoading(true);

    try {
      const res = await fetch("/api/gemini/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userText,
          language: lang,
          contextData: {
            vehiclesCount: vehicles.length,
            productsCount: products.length,
            ordersCount: orders.length,
            customersCount: customers.length,
            lowStockProducts: products.filter(p => p.stock <= 5).length,
            pendingOrders: orders.filter(o => o.status === "Pending Verification" || o.status === "Order Placed").length,
            totalSales: orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0)
          }
        })
      });

      const data = await res.json();
      if (res.ok) {
        setMessages(prev => [
          ...prev,
          {
            id: `ai_${Date.now()}`,
            sender: "ai",
            text: data.reply || (isBng ? "আপনার অনুরোধ সফলভাবে প্রক্রিয়াজাত করা হয়েছে।" : "Your request has been successfully processed."),
            actionSummary: data.actionSummary,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ]);
        if (data.actionPerformed) {
          triggerDashboardRefresh();
        }
      } else {
        throw new Error(data.error || "Server error");
      }
    } catch (err: any) {
      console.error("Copilot error:", err);
      // Fallback local intent parser & responder if API key is missing or network fails
      let fallbackReply = isBng
        ? "এআই সার্ভার সংযোগে সমস্যা হয়েছে। দয়া করে আপনার GEMINI_API_KEY কনফিগারেশন চেক করুন।"
        : "AI server connection error. Please verify your GEMINI_API_KEY configuration in Vercel settings.";
      
      let actionSummary = undefined;

      const lower = userText.toLowerCase();
      if (lower.includes("stock") || lower.includes("স্টক") || lower.includes("parts") || lower.includes("vehicle")) {
        fallbackReply = isBng
          ? `বর্তমানে আপনার স্টোরে মোট ${vehicles.length}টি স্কুটার এবং ${products.length}টি স্পেয়ার পার্টস রয়েছে। কম স্টক আছে এমন আইটেম: ${products.filter(p => p.stock <= 5).length}টি।`
          : `You currently have ${vehicles.length} vehicles and ${products.length} spare parts listed. Low stock alerts: ${products.filter(p => p.stock <= 5).length}.`;
      } else if (lower.includes("order") || lower.includes("অর্ডার") || lower.includes("sales") || lower.includes("বিক্রি")) {
        fallbackReply = isBng
          ? `মোট অর্ডার সংখ্যা: ${orders.length}টি। পেন্ডিং অর্ডার রয়েছে: ${orders.filter(o => o.status === "Pending Verification" || o.status === "Order Placed").length}টি। মোট সেলস: ₹${orders.reduce((s, o) => s + (o.totalAmount || 0), 0).toLocaleString()}`
          : `Total orders: ${orders.length}. Pending verification: ${orders.filter(o => o.status === "Pending Verification" || o.status === "Order Placed").length}. Total sales: ₹${orders.reduce((s, o) => s + (o.totalAmount || 0), 0).toLocaleString()}`;
      }

      setMessages(prev => [
        ...prev,
        {
          id: `ai_fb_${Date.now()}`,
          sender: "ai",
          text: fallbackReply,
          actionSummary,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Floating Copilot Trigger Button at Bottom-Right */}
      <div className="fixed bottom-6 right-6 z-50">
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="relative group flex items-center gap-2.5 bg-gradient-to-r from-indigo-600 via-indigo-700 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 text-white px-5 py-3.5 rounded-full shadow-2xl hover:shadow-indigo-500/30 transition-all duration-300 cursor-pointer font-bold text-xs border border-white/20"
          title="Admin AI Copilot"
        >
          <div className="relative">
            <Sparkles className="w-5 h-5 animate-pulse text-amber-300" />
            <span className="absolute -top-1 -right-1 flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
          </div>
          <span className="tracking-wide">
            {isBng ? "এআই কোপাইলট" : "Admin AI Copilot"}
          </span>
        </button>
      </div>

      {/* Copilot Chat Drawer / Window */}
      {isOpen && (
        <div className="fixed bottom-24 right-6 w-96 max-w-[calc(100vw-3rem)] h-[540px] max-h-[calc(100vh-8rem)] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 z-50 flex flex-col overflow-hidden animate-fade-in">
          {/* Header */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 flex items-center justify-between border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-indigo-600/30 text-indigo-300 rounded-xl border border-indigo-500/30">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold tracking-tight">
                  {isBng ? "সুদীপ্ত ইভি অ্যাডমিন এআই কোপাইলট" : "Sudipta EV Admin AI Copilot"}
                </h4>
                <p className="text-[10px] text-emerald-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {isBng ? "Gemini 2.5 Flash সক্রিয়" : "Gemini 2.5 Flash Connected"}
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="p-1.5 hover:bg-white/10 rounded-xl text-slate-300 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Messages Body */}
          <div className="flex-1 p-4 overflow-y-auto space-y-3.5 bg-slate-50 dark:bg-slate-950/50">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.sender === "ai" && (
                  <div className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Bot className="w-3.5 h-3.5" />
                  </div>
                )}
                <div
                  className={`max-w-[80%] p-3.5 rounded-2xl text-xs leading-relaxed ${
                    msg.sender === "user"
                      ? "bg-indigo-600 text-white rounded-br-none shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-bl-none shadow-xs border border-slate-100 dark:border-slate-800"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text}</p>

                  {/* Action Summary Card if AI executed database write */}
                  {msg.actionSummary && (
                    <div className="mt-3 p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-emerald-900 dark:text-emerald-200 text-[11px]">
                      <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400 mb-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{msg.actionSummary.title}</span>
                      </div>
                      <p className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80 font-mono">
                        {msg.actionSummary.details}
                      </p>
                    </div>
                  )}

                  <span className={`block text-[9px] mt-1.5 ${msg.sender === "user" ? "text-indigo-200" : "text-slate-400"} text-right`}>
                    {msg.timestamp}
                  </span>
                </div>
                {msg.sender === "user" && (
                  <div className="w-7 h-7 rounded-xl bg-slate-800 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <User className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex gap-2.5 items-center text-xs text-slate-400">
                <div className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center animate-pulse">
                  <Bot className="w-3.5 h-3.5" />
                </div>
                <span>{isBng ? "এআই চিন্তা করছে..." : "AI Copilot is analyzing..."}</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Footer */}
          <form onSubmit={handleSend} className="p-3 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isBng ? "স্টক, অর্ডার বা হোয়াটসঅ্যাপ মেসেজ পেস্ট করুন..." : "Ask stock, orders or paste WhatsApp note..."}
              className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="p-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-xl transition cursor-pointer shadow-sm"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
