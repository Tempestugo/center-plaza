import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AuthModal } from "@/components/AuthModal";
import { ShareModal } from "@/components/ShareModal";
import { BookingFlow } from "@/components/BookingFlow";
import { useAuth } from "@/contexts/AuthContext";
import { useFavorites } from "@/contexts/FavoritesContext";
import { roomService, RoomType } from "@/services/api";
import { getTailoredRoomDescription, getRoomReviewStats } from "@/hooks/useRooms";
import { toast } from "sonner";
import { 
  Star, 
  MapPin, 
  Users, 
  Wifi, 
  Car, 
  Coffee,
  ArrowLeft,
  Heart,
  Share2,
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  CreditCard
} from "lucide-react";
import { format, addDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import { gtmEvent } from "@/lib/gtm";
import accommodation1 from "@/assets/accommodation-1.jpg";
import accommodation2 from "@/assets/accommodation-2.jpg";
import accommodation3 from "@/assets/accommodation-3.jpg";

const FALLBACK_IMAGES = [accommodation1, accommodation2, accommodation3];

const parseLocalYmd = (ymd: string): Date => {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
};

const HospedagemDetalhes = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { addToFavorites, removeFromFavorites, isFavorite } = useFavorites();
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const [checkInStr, setCheckInStr] = useState<string>(todayStr);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [guests, setGuests] = useState(2);
  const [nights, setNights] = useState(1);
  const [withBreakfast, setWithBreakfast] = useState(true);
  const [applyBlackFriday, setApplyBlackFriday] = useState(false);
  const [defaultBreakfastPrice, setDefaultBreakfastPrice] = useState<number>(25);
  const [promoShortDate, setPromoShortDate] = useState<string>("05/12");
  const [dynamicTotal, setDynamicTotal] = useState<number | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [bookingFlowOpen, setBookingFlowOpen] = useState(false);
  const [room, setRoom] = useState<RoomType | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (id) {
      fetchRoomDetails();
    }
    fetch("/api/settings/default_breakfast_price")
      .then((r) => r.json())
      .then((d) => {
        if (d.value !== undefined && d.value !== null && String(d.value).trim() !== "") {
          const parsed = parseFloat(String(d.value));
          if (!isNaN(parsed) && parsed >= 0) {
            setDefaultBreakfastPrice(parsed);
          }
        }
      })
      .catch(() => {});
    fetch("/api/settings/promo_text")
      .then((r) => r.json())
      .then((d) => {
        if (d.value && String(d.value).trim()) {
          const cleanDate = String(d.value).replace(/válido até\s*/i, "").trim();
          if (cleanDate) setPromoShortDate(cleanDate);
        }
      })
      .catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!room?.id || !checkInStr || nights < 1) {
      setDynamicTotal(null);
      return;
    }
    const startDate = parseLocalYmd(checkInStr);
    const endStr = format(addDays(startDate, nights), "yyyy-MM-dd");
    const fallbackNightly = Number(room.price_per_night) || 0;
    roomService
      .calculatePrice(room.id, checkInStr, endStr)
      .then((data) => {
        if (data && Array.isArray(data.daily_breakdown) && data.daily_breakdown.length > 0) {
          const sum = data.daily_breakdown.reduce((acc, day) => {
            const isSpecialHoliday = Boolean(
              day.label || day.date?.endsWith("-12-30") || day.date?.endsWith("-12-31")
            );
            const dayPrice = day.is_custom && isSpecialHoliday ? Number(day.price) : fallbackNightly;
            return acc + dayPrice;
          }, 0);
          setDynamicTotal(Math.round(sum * 100) / 100);
        } else if (data && typeof data.total_amount === "number") {
          setDynamicTotal(fallbackNightly * nights);
        } else {
          setDynamicTotal(null);
        }
      })
      .catch(() => setDynamicTotal(null));
  }, [room?.id, room?.price_per_night, checkInStr, nights]);

  const fetchRoomDetails = async () => {
    try {
      setLoading(true);
      const roomData = await roomService.getById(parseInt(id!));
      setRoom(roomData);
      const maxOcc = roomData.max_occupancy ?? roomData.capacity ?? 2;
      setGuests(Math.max(1, Math.min(2, maxOcc)));
    } catch (error) {
      console.error('Erro ao buscar detalhes do quarto:', error);
      toast.error('Erro ao carregar detalhes da acomodação');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="pt-20">
          <div className="container mx-auto px-4 py-8">
            <div className="text-center">Carregando...</div>
          </div>
        </main>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="pt-20">
          <div className="container mx-auto px-4 py-8">
            <div className="text-center">Acomodação não encontrada</div>
          </div>
        </main>
      </div>
    );
  }

  
let amenities: string[] = [];
if (room.amenities) {
  if (Array.isArray(room.amenities)) {
    amenities = room.amenities;
  } else {
    try {
      const parsed = JSON.parse(room.amenities as unknown as string);
      amenities = Array.isArray(parsed) ? parsed : [];
    } catch {
      amenities = (room.amenities as unknown as string).split(',').map(a => a.trim());
    }
  }
}

  const reviewStats = getRoomReviewStats(room.id, room.name);
  const tailoredDescription = getTailoredRoomDescription(room.name, room.description);

  // Comodidades completas e enriquecidas
  const fullFeatures = amenities.length > 0 
    ? amenities 
    : ["Ar-condicionado", "Wi-Fi de Alta Velocidade", "TV a Cabo", "Frigobar", "Chuveiro com Aquecimento Central", "Serviço de Quarto"];

  const accommodation = {
    id: room.id,
    name: room.name,
    location: "Bela Vista, São Paulo (A 350m do Metrô)",
    rating: reviewStats.rating,
    reviewCount: reviewStats.count,
    price: room.price_per_night,
    maxGuests: room.max_occupancy ?? room.capacity ?? 2,
    bedrooms: Math.ceil((room.max_occupancy ?? room.capacity ?? 2) / 2),
    bathrooms: 1,
    images: (room.images && room.images.length > 0)
      ? room.images.map(img => img.url)
      : FALLBACK_IMAGES,
    description: tailoredDescription,
    features: fullFeatures,
    reviews: [
      {
        id: 1,
        name: "Carlos Eduardo Mendes",
        rating: 5,
        comment: "Excelente estadia no Center Plaza! Quarto muito limpo, cama confortável, chuveiro com aquecimento perfeito e ar-condicionado gelando bem."
      },
      {
        id: 2,
        name: "Patrícia R. Alencar",
        rating: 5,
        comment: "Localização imbatível na Bela Vista, a poucos passos do metrô São Joaquim e de excelentes opções gastronômicas. Equipe muito prestativa na recepção 24h."
      }
    ]
  };

  const nextImage = () => {
    setCurrentImageIndex((prev) => 
      prev === accommodation.images.length - 1 ? 0 : prev + 1
    );
  };

  const prevImage = () => {
    setCurrentImageIndex((prev) => 
      prev === 0 ? accommodation.images.length - 1 : prev - 1
    );
  };

  const handleFavorite = () => {
    if (!isAuthenticated) {
      setAuthModalOpen(true);
      return;
    }
    
    const isCurrentlyFavorited = isFavorite(accommodation.id.toString());
    
    if (isCurrentlyFavorited) {
      removeFromFavorites(accommodation.id.toString());
      toast.success("Removido dos favoritos");
    } else {
      addToFavorites({
        id: accommodation.id.toString(),
        name: accommodation.name,
        location: accommodation.location,
        price: accommodation.price,
        rating: accommodation.rating,
        image: accommodation.images[0] || FALLBACK_IMAGES[0]
      });
      toast.success("Adicionado aos favoritos");
    }
  };

  const handleShare = () => {
    setShareModalOpen(true);
  };

  const baseNightPrice = Number(accommodation.price) || 0;
  const effectiveBreakfastMode: "none" | "included" | "optional" =
    room.breakfast_mode === "included" ? "included" : "optional";

  const rawBreakfastPrice =
    room.breakfast_price != null && Number(room.breakfast_price) > 0
      ? Number(room.breakfast_price)
      : defaultBreakfastPrice * accommodation.maxGuests;

  const breakfastAddonPerNight =
    rawBreakfastPrice > baseNightPrice
      ? Math.round((rawBreakfastPrice - baseNightPrice) * 100) / 100
      : rawBreakfastPrice;

  const hasFreeBreakfast3NightsPromo = Number((room as any).free_breakfast_3nights) === 1;
  const isFreeBreakfastUnlocked = hasFreeBreakfast3NightsPromo && nights >= 3;
  const freeBreakfastSavings = isFreeBreakfastUnlocked
    ? Math.round(breakfastAddonPerNight * nights * 100) / 100
    : 0;
  const potential3NightsSavings = Math.round(breakfastAddonPerNight * 3 * 100) / 100;

  const extraBreakfastPerNight =
    effectiveBreakfastMode === "optional" && withBreakfast && !isFreeBreakfastUnlocked
      ? breakfastAddonPerNight
      : 0;

  const baseStayTotal = dynamicTotal !== null ? Number(dynamicTotal) : baseNightPrice * nights;
  const subtotalPrice = Math.round((baseStayTotal + extraBreakfastPerNight * nights) * 100) / 100;
  const displayedNightPrice = Math.round((subtotalPrice / nights) * 100) / 100;

  const checkInDateObj = parseLocalYmd(checkInStr);
  const checkOutDateObj = addDays(checkInDateObj, nights);
  const checkOutStr = format(checkOutDateObj, "yyyy-MM-dd");
  const formattedCheckIn = format(checkInDateObj, "dd/MM/yyyy");
  const formattedCheckOut = format(checkOutDateObj, "dd/MM/yyyy");

  const hasBlackFridayPromo = Number((room as any).black_friday_promo) === 1;
  const checkInMonth = checkInDateObj.getMonth() + 1; // 1 = Jan, 2 = Feb
  const isJanFebStay = checkInMonth === 1 || checkInMonth === 2;
  const isEligibleForFreeThirdNight = hasBlackFridayPromo && isJanFebStay && nights >= 3;
  const blackFridayDiscount = isEligibleForFreeThirdNight ? displayedNightPrice : 0;
  const totalPrice = Math.max(0, Math.round((subtotalPrice - blackFridayDiscount) * 100) / 100);

  const handleToggleBlackFridayPromo = (checked: boolean) => {
    setApplyBlackFriday(checked);
    if (checked) {
      if (nights < 3) setNights(3);
      if (checkInMonth !== 1 && checkInMonth !== 2) {
        const nextJanYear = new Date().getMonth() >= 2 ? new Date().getFullYear() + 1 : new Date().getFullYear();
        setCheckInStr(`${nextJanYear}-01-01`);
      }
    }
  };

  const formattedNightly = displayedNightPrice.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const formattedDiscount = blackFridayDiscount.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const formattedTotal = totalPrice.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const formattedFreeBreakfastSavings = freeBreakfastSavings.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const breakfastSummaryLabel =
    isFreeBreakfastUnlocked
      ? "Café da manhã grátis"
      : effectiveBreakfastMode === "included"
      ? "Incluso na diária"
      : withBreakfast
      ? "Com café da manhã"
      : "Sem café da manhã";

  const whatsappLines = [
    `Olá! Gostaria de fazer uma reserva no *Center Plaza Hotel*:`,
    ``,
    `• *Acomodação:* ${accommodation.name}`,
    ...(hasBlackFridayPromo
      ? [
          `• *Campanha:* Black Friday - 3ª Diária por nossa conta (Reservas de 01/01 a 28/02)`,
        ]
      : []),
    ...(isFreeBreakfastUnlocked
      ? [
          `• *Promoção:* Café da manhã grátis em todos os dias (3+ diárias - economia de R$ ${formattedFreeBreakfastSavings})`,
        ]
      : []),
    `• *Regime:* ${breakfastSummaryLabel}`,
    `• *Check-in:* ${formattedCheckIn}`,
    `• *Check-out:* ${formattedCheckOut} (${nights} ${nights === 1 ? "noite" : "noites"})`,
    `• *Hóspedes:* ${guests} ${guests === 1 ? "pessoa" : "pessoas"}`,
    `• *Valor da diária:* R$ ${formattedNightly}/noite`,
    ...(blackFridayDiscount > 0
      ? [`• *Benefício Black Friday (3ª diária grátis):* - R$ ${formattedDiscount}`]
      : []),
    `• *Valor total (${nights} ${nights === 1 ? "diária" : "diárias"}):* R$ ${formattedTotal}`,
    ``,
    `Podem confirmar a disponibilidade para essas datas?`,
  ];

  const whatsappMessage = whatsappLines.join("\n");

  const whatsappBookingUrl = `https://wa.me/551132893757?text=${encodeURIComponent(whatsappMessage)}`;

  const handleBookNow = () => {
    gtmEvent("reserva_whatsapp", {
      quarto: accommodation.name,
      cafe_da_manha: breakfastSummaryLabel,
      preco: displayedNightPrice,
      valor: totalPrice,
      currency: "BRL",
      noites: nights,
      hospedes: guests,
      check_in: checkInStr,
      check_out: checkOutStr,
      reserva_id: `wa_${accommodation.id}_${Date.now()}`,
    });
  };

  const isRoomActive = room.is_active !== 0 && (room as any).is_active !== false;

  return (
    <div className="min-h-screen">
      <Header />
      
      <main className="pt-20">
        {}
        <div className="container mx-auto px-4 py-4">
          <Button variant="ghost" onClick={() => navigate("/hospedagens")} className="mb-4">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Voltar às hospedagens
          </Button>

          {!isRoomActive && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 p-4 flex items-center justify-between text-rose-800 dark:text-rose-200 mb-6">
              <div className="flex items-center gap-2">
                <span className="text-lg">🚫</span>
                <span className="font-semibold text-sm">Esta acomodação está temporariamente com as reservas esgotadas/indisponíveis.</span>
              </div>
              <Badge className="bg-rose-600 text-white">Reservas Esgotadas</Badge>
            </div>
          )}
        </div>

        {}
        <section className="container mx-auto px-4 mb-8">
          <div className="relative h-96 md:h-[500px] rounded-xl overflow-hidden mb-4">
            <img 
              src={accommodation.images[currentImageIndex]} 
              alt={accommodation.name}
              className="w-full h-full object-cover"
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                const fallback = FALLBACK_IMAGES[currentImageIndex % FALLBACK_IMAGES.length];
                if (target.src !== fallback) target.src = fallback;
              }}
            />
            
            {}
            <button 
              onClick={prevImage}
              className="absolute left-4 top-1/2 -translate-y-1/2 bg-black/50 text-white p-2 rounded-full hover:bg-black/70 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button 
              onClick={nextImage}
              className="absolute right-4 top-1/2 -translate-y-1/2 bg-black/50 text-white p-2 rounded-full hover:bg-black/70 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            {}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2">
              {accommodation.images.map((_, index) => (
                <button
                  key={index}
                  onClick={() => setCurrentImageIndex(index)}
                  className={`w-2 h-2 rounded-full transition-colors ${
                    index === currentImageIndex ? 'bg-white' : 'bg-white/50'
                  }`}
                />
              ))}
            </div>

            {}
            <div className="absolute top-4 right-4 flex gap-2">
              <Button variant="secondary" size="icon" className="bg-white/90 hover:bg-white" onClick={handleShare}>
                <Share2 className="h-4 w-4" />
              </Button>
              {isAuthenticated && (
                <Button 
                  variant="secondary" 
                  size="icon" 
                  className={`bg-white/90 hover:bg-white ${isFavorite(accommodation.id.toString()) ? "text-red-500" : ""}`}
                  onClick={handleFavorite}
                >
                  <Heart className={`h-4 w-4 ${isFavorite(accommodation.id.toString()) ? "fill-current" : ""}`} />
                </Button>
              )}
            </div>
          </div>
        </section>

        {}
        <section className="container mx-auto px-4 mb-16">
          <div className="grid lg:grid-cols-3 gap-8">
            {}
            <div className="lg:col-span-2 space-y-8">
              {}
              <div>
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h1 className="text-3xl font-bold mb-2">{accommodation.name}</h1>
                    <div className="flex items-center gap-4 text-muted-foreground mb-4">
                      <div className="flex items-center gap-1">
                        <MapPin className="w-4 h-4" />
                        <span>{accommodation.location}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Users className="w-4 h-4" />
                        <span>Até {accommodation.maxGuests} hóspedes</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1">
                        <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                        <span className="font-semibold">{accommodation.rating}</span>
                      </div>
                      <span className="text-muted-foreground">({accommodation.reviewCount} avaliações)</span>
                    </div>
                  </div>
                  
                  <div className="text-right shrink-0 pl-4">
                    <div className="text-2xl sm:text-3xl font-extrabold text-primary whitespace-nowrap">
                      R$ {displayedNightPrice.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">por noite</div>
                  </div>
                </div>

                {}
                <div className="flex gap-4 text-sm text-muted-foreground">
                  <span>{accommodation.bedrooms} quartos</span>
                  <span>•</span>
                  <span>{accommodation.bathrooms} banheiros</span>
                  <span>•</span>
                  <span>Até {accommodation.maxGuests} hóspedes</span>
                </div>
              </div>

              {}
              <div>
                <h2 className="text-xl font-semibold mb-4">Sobre esta hospedagem</h2>
                <p className="text-muted-foreground leading-relaxed">
                  {accommodation.description}
                </p>
              </div>

              {}
              <div>
                <h2 className="text-xl font-semibold mb-4">O que o hotel tem a oferecer</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {accommodation.features.map((feature, index) => (
                    <div key={index} className="flex items-center gap-3 p-3 border rounded-lg bg-card">
                      <div className="w-2 h-2 bg-amber-500 rounded-full" />
                      <span className="text-sm font-medium">{feature}</span>
                    </div>
                  ))}
                </div>
              </div>

              {}
              <div>
                <h2 className="text-xl font-semibold mb-4">Avaliações</h2>
                <div className="space-y-4">
                  {accommodation.reviews.map((review) => (
                    <Card key={review.id}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between mb-2">
                          <div>
                            <h4 className="font-semibold">{review.name}</h4>
                          </div>
                          <div className="flex">
                            {[...Array(review.rating)].map((_, i) => (
                              <Star key={i} className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                            ))}
                          </div>
                        </div>
                        <p className="text-muted-foreground">{review.comment}</p>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            </div>

            {}
            <div className="lg:col-span-1">
              <Card className="sticky top-24 overflow-hidden">
                <CardContent className="p-4 sm:p-6">
                  <div className="space-y-4">
                    <div className="text-center">
                      {isFreeBreakfastUnlocked ? (
                        <div className="flex items-center justify-center gap-2 mb-1.5">
                          <span className="text-base text-muted-foreground line-through font-medium">
                            R$ {(displayedNightPrice + breakfastAddonPerNight).toLocaleString("pt-BR")}
                          </span>
                          <span className="text-xs bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-bold px-2 py-0.5 rounded-md">
                            CAFÉ GRÁTIS
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center gap-2 mb-1.5">
                          <span className="text-base text-muted-foreground line-through font-medium">
                            R$ {Math.round(displayedNightPrice / 0.75).toLocaleString("pt-BR")}
                          </span>
                          <span className="text-xs bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-bold px-2 py-0.5 rounded-md">
                            -25% OFF
                          </span>
                        </div>
                      )}
                      <div className="text-3xl sm:text-4xl font-extrabold text-primary mb-0.5">
                        R$ {displayedNightPrice.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs text-muted-foreground font-medium">
                        por noite ({breakfastSummaryLabel.toLowerCase()})
                      </div>
                    </div>

                    {hasBlackFridayPromo && (
                      <label
                        htmlFor="black-friday-promo-checkbox"
                        className={`flex items-start justify-between p-3 rounded-lg border cursor-pointer transition-all select-none ${
                          applyBlackFriday || isEligibleForFreeThirdNight
                            ? "border-amber-400 bg-stone-950 text-white ring-1 ring-amber-400 shadow-md"
                            : "border-amber-500/50 bg-stone-950/90 text-white hover:bg-stone-950"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            id="black-friday-promo-checkbox"
                            type="checkbox"
                            checked={applyBlackFriday || isEligibleForFreeThirdNight}
                            onChange={(e) => handleToggleBlackFridayPromo(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-500 focus:ring-amber-500 accent-amber-500 cursor-pointer"
                          />
                          <div className="space-y-0.5">
                            <div className="text-xs font-extrabold text-amber-400 uppercase tracking-wide">
                              Black Friday • 3ª Diária Grátis
                            </div>
                            <div className="text-[11px] text-stone-200 leading-snug">
                              Na compra de 2 diárias, a <strong>3ª sai por nossa conta</strong>! Válido até {promoShortDate} para reservas de <strong>01/01 a 28/02</strong>.
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-400 text-stone-950 shrink-0 ml-2">
                          3ª GRÁTIS
                        </span>
                      </label>
                    )}

                    {hasFreeBreakfast3NightsPromo && (
                      isFreeBreakfastUnlocked ? (
                        <div className="p-3 rounded-lg border border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100 shadow-sm space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                              <Coffee className="w-4 h-4 shrink-0" />
                              Café da manhã GRÁTIS liberado!
                            </span>
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-emerald-600 text-white shrink-0">
                              ECONOMIZE R$ {freeBreakfastSavings.toLocaleString("pt-BR")}
                            </span>
                          </div>
                          <p className="text-[11px] text-emerald-800 dark:text-emerald-200 leading-snug">
                            Todos os <strong>{nights} dias</strong> com café da manhã <strong>por conta do hotel</strong> (valor normal: <span className="line-through">R$ {formattedFreeBreakfastSavings}</span>).
                          </p>
                        </div>
                      ) : (
                        <div className="p-3 rounded-lg border border-emerald-400/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-100 space-y-2">
                          <div className="flex items-start gap-2">
                            <Coffee className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            <div className="text-[11px] leading-snug">
                              <div className="font-bold text-emerald-800 dark:text-emerald-300">
                                Ganhe Café da Manhã Grátis em todos os dias!
                              </div>
                              <p className="text-emerald-700 dark:text-emerald-200/90 mt-0.5">
                                Adicione mais <strong>{3 - nights} {3 - nights === 1 ? "noite" : "noites"}</strong> (3+ diárias) e economize <strong>R$ {potential3NightsSavings.toLocaleString("pt-BR")}</strong> no café da manhã.
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setNights(3)}
                            className="w-full h-7 text-xs font-bold border-emerald-500 text-emerald-700 hover:bg-emerald-600 hover:text-white dark:text-emerald-300"
                          >
                            Selecionar 3 diárias e ganhar café grátis
                          </Button>
                        </div>
                      )
                    )}

                    {effectiveBreakfastMode === "optional" && !isFreeBreakfastUnlocked ? (
                      <label
                        htmlFor="include-breakfast-checkbox"
                        className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-all select-none ${
                          withBreakfast
                            ? "border-amber-500 bg-amber-500/10 ring-1 ring-amber-500"
                            : "border-input hover:bg-muted/40"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            id="include-breakfast-checkbox"
                            type="checkbox"
                            checked={withBreakfast}
                            onChange={(e) => setWithBreakfast(e.target.checked)}
                            className="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500 accent-amber-600 cursor-pointer"
                          />
                          <div>
                            <div className="text-sm font-semibold flex items-center gap-1.5">
                              <Coffee className="w-4 h-4 text-amber-600" />
                              {withBreakfast ? "Café da manhã incluído" : "Incluir café da manhã"}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {withBreakfast
                                ? `Desmarque para tarifa sem café (R$ ${baseNightPrice.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/noite)`
                                : `Diária com café: R$ ${(baseNightPrice + breakfastAddonPerNight).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/noite`}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded shrink-0 ${
                            withBreakfast
                              ? "bg-amber-500 text-stone-950"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {withBreakfast
                            ? "Incluso"
                            : `+ R$ ${breakfastAddonPerNight.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        </span>
                      </label>
                    ) : (
                      <div className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-muted/50 border text-xs font-medium text-muted-foreground">
                        <Coffee className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>
                          {effectiveBreakfastMode === "included"
                            ? "Café da manhã incluso na diária"
                            : "Tarifa sem café da manhã"}
                        </span>
                      </div>
                    )}

                    <div className="w-full min-w-0">
                      <label className="text-sm font-medium mb-1.5 block">Data de check-in</label>
                      <div className="relative w-full min-w-0 overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
                        <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground w-4 h-4 pointer-events-none z-10" />
                        <input
                          type="date"
                          className="w-full min-w-0 max-w-full box-border pl-9 pr-3 py-2 text-xs sm:text-sm font-medium bg-transparent focus:outline-none [color-scheme:light] dark:[color-scheme:dark]"
                          value={checkInStr}
                          min={todayStr}
                          onChange={(e) => {
                            if (e.target.value) setCheckInStr(e.target.value);
                          }}
                        />
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1">
                        Check-out previsto: <span className="font-medium text-foreground">{formattedCheckOut}</span>
                      </p>
                    </div>

                    {}
                    <div>
                      <label className="text-sm font-medium mb-2 block">Hóspedes</label>
                      <div className="flex items-center gap-2">
                        <Button 
                          variant="outline" 
                          size="icon"
                          onClick={() => setGuests(Math.max(1, guests - 1))}
                        >
                          -
                        </Button>
                        <span className="w-8 text-center">{guests}</span>
                        <Button 
                          variant="outline" 
                          size="icon"
                          onClick={() => setGuests(Math.min(accommodation.maxGuests, guests + 1))}
                        >
                          +
                        </Button>
                      </div>
                    </div>

                    {}
                    <div>
                      <label className="text-sm font-medium mb-2 block">Noites</label>
                      <div className="flex items-center gap-2">
                        <Button 
                          variant="outline" 
                          size="icon"
                          onClick={() => setNights(Math.max(1, nights - 1))}
                        >
                          -
                        </Button>
                        <span className="w-8 text-center">{nights}</span>
                        <Button 
                          variant="outline" 
                          size="icon"
                          onClick={() => setNights(nights + 1)}
                        >
                          +
                        </Button>
                      </div>
                    </div>

                    {}
                    <div className="border-t pt-4">
                      <div className="flex justify-between mb-2">
                        <span>R$ {displayedNightPrice.toLocaleString("pt-BR")} x {nights} {nights === 1 ? "noite" : "noites"}</span>
                        <span>R$ {subtotalPrice.toLocaleString("pt-BR")}</span>
                      </div>
                      {blackFridayDiscount > 0 && (
                        <div className="flex justify-between mb-2 text-amber-600 dark:text-amber-400 font-semibold text-sm">
                          <span>Black Friday (3ª diária grátis)</span>
                          <span>- R$ {blackFridayDiscount.toLocaleString("pt-BR")}</span>
                        </div>
                      )}
                      {isFreeBreakfastUnlocked && (
                        <div className="flex justify-between mb-2 text-emerald-600 dark:text-emerald-400 font-semibold text-sm">
                          <span>Café da manhã ({nights} dias)</span>
                          <span>
                            <span className="line-through text-muted-foreground font-normal mr-1.5 text-xs">
                              R$ {freeBreakfastSavings.toLocaleString("pt-BR")}
                            </span>
                            GRÁTIS
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between mb-2 text-muted-foreground text-sm">
                        <span>Regime</span>
                        <span className="font-medium text-foreground">{breakfastSummaryLabel}</span>
                      </div>
                      <div className="flex justify-between mb-2 text-muted-foreground">
                        <span>Taxa de serviço</span>
                        <span className="text-emerald-600 font-medium">Inclusa</span>
                      </div>
                      <div className="flex justify-between font-semibold text-lg border-t pt-2">
                        <span>Total</span>
                        <span>R$ {totalPrice.toLocaleString("pt-BR")}</span>
                      </div>
                    </div>

                    {isRoomActive ? (
                      <Button 
                        asChild
                        className="w-full bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold shadow-md border-0 cursor-pointer" 
                        size="lg"
                      >
                        <a
                          href={whatsappBookingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={handleBookNow}
                        >
                          <svg className="mr-2 h-5 w-5 fill-current shrink-0" viewBox="0 0 24 24">
                            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
                            <path d="M12 0C5.373 0 0 5.373 0 12c0 2.123.554 4.118 1.523 5.847L0 24l6.347-1.496A11.935 11.935 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.794 9.794 0 01-5.001-1.37l-.36-.214-3.713.876.938-3.591-.235-.371A9.795 9.795 0 012.182 12C2.182 6.57 6.57 2.182 12 2.182S21.818 6.57 21.818 12 17.43 21.818 12 21.818z" />
                          </svg>
                          Reservar pelo WhatsApp
                        </a>
                      </Button>
                    ) : (
                      <Button 
                        className="w-full bg-rose-100 text-rose-700 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 cursor-not-allowed" 
                        size="lg"
                        disabled
                      >
                        Reservas Esgotadas
                      </Button>
                    )}

                    <p className="text-xs text-muted-foreground text-center">
                      Atendimento imediato via WhatsApp • Sem taxas
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>
      </main>

      <Footer />

      {}
      <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} />
      <ShareModal 
        open={shareModalOpen}
        onOpenChange={setShareModalOpen}
        accommodationName={accommodation.name}
        accommodationUrl={window.location.pathname}
      />
      <BookingFlow 
        open={bookingFlowOpen}
        onOpenChange={setBookingFlowOpen}
        accommodation={{
          id: accommodation.id,
          hotelId: room.hotel_id,
          name: accommodation.name,
          location: accommodation.location,
          price: baseNightPrice,
          maxGuests: accommodation.maxGuests,
          image: accommodation.images[0] || FALLBACK_IMAGES[0],
          amenities: accommodation.features,
          isActive: isRoomActive
        }}
      />
    </div>
  );
};

export default HospedagemDetalhes;