"use client";

import { useEffect, useState } from "react";
import Navbar from "./Navbar";
import Hero from "./Hero";
import UploadCard from "./UploadCard";
import DemoPreview from "./DemoPreview";
import RestaurantCards from "./RestaurantCards";
import StickyCart from "./StickyCart";
import CartSidebar from "./CartSidebar";
import Method from "./Method";
import Footer from "./Footer";
import ChatToggleButton from "./ChatToggleButton";
import ChatPanel from "./ChatPanel";
import OrderTracker from "./OrderTracker";
import PrivacyNotice from "./PrivacyNotice";
import LiveCart from "./live/LiveCart";
import LiveResults from "./live/LiveResults";
import LiveTracker from "./live/LiveTracker";
import { useLiveStore } from "@/app/_lib/liveStore";
import { useOrderStore } from "@/app/_lib/orderStore";
import type { MatchResult, AnalyzeImageResult } from "@/app/_lib/types";

export default function HomeClient({ live }: { live: boolean }) {
  const loadLive = useLiveStore((s) => s.load);
  const setLiveCartOpen = useLiveStore((s) => s.setCartOpen);

  useEffect(() => {
    if (live) void loadLive();
  }, [live, loadLive]);

  const [matchResults, setMatchResults] = useState<MatchResult[]>([]);
  const [analysis, setAnalysis] = useState<AnalyzeImageResult | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  const activeOrder = useOrderStore((s) => s.activeOrder);
  const setActiveOrder = useOrderStore((s) => s.setActiveOrder);
  const clearActiveOrder = useOrderStore((s) => s.clearActiveOrder);

  const handleOrderPlaced = ({
    orderId,
    eta,
    restaurantName,
  }: {
    orderId: string;
    eta: string;
    restaurantName?: string;
    total?: number;
  }) => {
    const minsMatch = eta?.match(/(\d+)/);
    const mins = minsMatch ? parseInt(minsMatch[1]) : 35;
    const estimatedDelivery = new Date(Date.now() + mins * 60000);

    setActiveOrder({
      orderId,
      estimatedDelivery,
      // The agent reports which restaurant actually took the order.
      restaurantName: restaurantName || "Your restaurant",
    });
    setChatOpen(false); // Close chat to show tracker clearly
  };

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navbar live={live} />
      <main id="main-content">
        <Hero />
        <UploadCard
          live={live}
          onResults={setMatchResults}
          onAnalysis={setAnalysis}
        />
        {live ? (
          <LiveResults analysis={analysis} />
        ) : (
          <>
            <DemoPreview results={matchResults} analysis={analysis} />
            <RestaurantCards analysis={analysis} />
          </>
        )}
        <Method />
      </main>
      <Footer />
      {live ? (
        <LiveCart />
      ) : (
        <>
          <StickyCart />
          <CartSidebar />
        </>
      )}
      <PrivacyNotice live={live} />

      {/* AI Chat Agent */}
      <ChatToggleButton 
        onClick={() => setChatOpen(true)} 
        hasAnalysisContext={!!analysis} 
      />
      <ChatPanel 
        isOpen={chatOpen} 
        onClose={() => setChatOpen(false)} 
        dishAnalysis={analysis || undefined}
        onOrderPlaced={handleOrderPlaced}
        live={live}
        onOpenCheckout={() => {
          setChatOpen(false);
          setLiveCartOpen(true);
        }}
      />

      {/* Live Order Tracker */}
      {live && activeOrder?.live && (
        <LiveTracker
          key={activeOrder.orderId}
          orderId={activeOrder.orderId}
          restaurantName={activeOrder.restaurantName}
          onClose={clearActiveOrder}
        />
      )}
      {!live && activeOrder && !activeOrder.live && (
        <OrderTracker 
          orderId={activeOrder.orderId}
          estimatedDelivery={activeOrder.estimatedDelivery}
          restaurantName={activeOrder.restaurantName}
          onClose={clearActiveOrder}
        />
      )}
    </>
  );
}

