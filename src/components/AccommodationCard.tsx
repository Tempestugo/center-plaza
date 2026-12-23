import { useState, useEffect } from "react";
import { MapPin, Users, Star, Coffee, Clock } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { gtmEvent } from "@/lib/gtm";

interface AccommodationCardProps {
  id: number | string;
  name: string;
  image: string;
  location: string;
  rating: number;
  reviewCount: number;
  price: number;
  maxGuests: number;
  amenities: string[];
  description?: string;
  featured?: boolean;
  isActive?: boolean;
  breakfastMode?: 'none' | 'included' | 'optional';
  breakfastPrice?: number | null;
  promoBadgeText?: string | null;
  blackFridayPromo?: boolean;
  freeBreakfast3Nights?: boolean;
}

const getDefaultShortPromoDate = () => {
  return "05/12";
};

const CAFE_KEYWORDS = [
  "café da manhã",
  "cafe da manha",
  "café da manhã incluso",
  "cafe da manha incluso",
  "café incluso",
  "cafe incluso",
  "breakfast",
  "café matinal",
  "cafe matinal"
];

function hasCafe(amenities?: string[]): boolean {
  if (!amenities || !Array.isArray(amenities)) return false;
  return amenities.some(a => {
    if (typeof a !== "string") return false;
    const lower = a.toLowerCase().trim();
    return CAFE_KEYWORDS.some(kw => lower === kw || lower.includes("café da manhã") || lower.includes("cafe da manha") || lower.includes("breakfast"));
  });
}

const AccommodationCard = ({
  id,
  name,
  image,
  location,
  rating,
  reviewCount,
  price,
  maxGuests,
  amenities = [],
  description,
  featured = false,
  isActive = true,
  breakfastMode,
  breakfastPrice,
  promoBadgeText,
  blackFridayPromo,
  freeBreakfast3Nights,
}: AccommodationCardProps) => {
  const navigate = useNavigate();
  const isBlackFridayRoom = Boolean(blackFridayPromo);
  const isFreeBreakfast3Nights = Boolean(freeBreakfast3Nights);
  const [promoText, setPromoText] = useState<string>(getDefaultShortPromoDate());

  useEffect(() => {
    const defaultDate = getDefaultShortPromoDate();

    fetch('/api/settings/promo_text')
      .then(r => r.json())
      .then(d => {
        if (d.value && String(d.value).trim()) {
          const cleanDate = String(d.value).replace(/válido até\s*/i, '').trim();
          setPromoText(cleanDate || defaultDate);
        } else {
          setPromoText(defaultDate);
        }
      })
      .catch(() => setPromoText(defaultDate));
  }, []);

  const effectiveBreakfastMode: 'none' | 'included' | 'optional' =
    breakfastMode === 'included' ? 'included' : 'optional';

  const includesCafe = effectiveBreakfastMode === 'included';
  const hasOptionalCafe = effectiveBreakfastMode === 'optional';
  const hasBreakfastPrice = typeof breakfastPrice === 'number' && breakfastPrice > 0 && breakfastPrice > price;
  const displayPrice = hasBreakfastPrice ? Number(breakfastPrice) : Number(price);
  const fmtBrl = (v: number) =>
    v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const otherAmenities = (amenities || []).filter(
    a => !hasCafe([a])
  );

  const goToDetails = () => {
    navigate(`/hospedagem/${id}`);
  };

  return (
    <Card
      onClick={goToDetails}
      className={`card-elegant group overflow-hidden h-full flex flex-col cursor-pointer transition-all duration-300 hover:shadow-2xl hover:-translate-y-1.5
        ${!isActive ? "opacity-90 bg-muted/20 border border-stone-200/80 dark:border-stone-800" : "bg-card"}
        ${isActive && isBlackFridayRoom ? "border-2 border-amber-500 ring-2 ring-amber-400/50 shadow-[0_0_28px_rgba(245,158,11,0.22)]" : isActive ? "border border-stone-200/80 dark:border-stone-800 ring-1 ring-amber-400/40 hover:ring-amber-400" : ""}
      `}
    >
      {isActive && isBlackFridayRoom && (
        <div className="bg-gradient-to-r from-stone-950 via-neutral-900 to-stone-950 text-amber-400 px-4 py-1.5 text-[11px] font-extrabold tracking-wider uppercase flex items-center justify-between border-b border-amber-500/40">
          <span>🔥 BLACK FRIDAY CENTER PLAZA</span>
          <span className="bg-amber-400 text-stone-950 px-2 py-0.5 rounded font-black text-[10px]">3ª DIÁRIA GRÁTIS</span>
        </div>
      )}
      <div className="relative">
        <div className="image-overlay h-64 overflow-hidden">
          <img
            src={image}
            alt={name}
            className={`w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 ${!isActive ? "grayscale-[30%]" : ""}`}
          />
        </div>

        {/* Badge top-left: esgotado ou destaque (quando não for Black Friday, pois Black Friday já tem a faixa no topo) */}
        {!isActive ? (
          <Badge className="absolute top-4 left-4 bg-rose-600 text-white font-semibold shadow-md">
            🔴 Reservas Esgotadas
          </Badge>
        ) : !isBlackFridayRoom && featured ? (
          <Badge className="absolute top-4 left-4 bg-amber-500 text-stone-950 font-bold shadow-md">
            ⭐ Mais Reservado
          </Badge>
        ) : null}

        {/* Avaliações reais no topo direito */}
        <div className="absolute top-4 right-4 bg-stone-900/90 text-white backdrop-blur-md rounded-lg px-2.5 py-1 flex items-center gap-1.5 shadow-lg">
          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
          <span className="text-xs font-bold">{rating.toFixed(1)}</span>
          <span className="text-[11px] text-stone-300">({reviewCount})</span>
        </div>

        {/* Faixa na base da foto — Black Friday, Café Grátis 3+ diárias ou Café/Promo */}
        {isActive && isBlackFridayRoom ? (
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-r from-stone-950 via-stone-900 to-stone-950 text-amber-400 border-t border-amber-500/40 py-1.5 px-3 flex items-center justify-between font-bold shadow-md">
            <div className="flex items-center gap-1.5 text-xs truncate pr-2">
              <span>🎁 3ª Diária por nossa conta (01/01 a 28/02)</span>
            </div>
            <div className="flex items-center gap-1 text-[10px] font-extrabold bg-amber-500 text-stone-950 px-2 py-0.5 rounded-full shrink-0">
              <Clock className="w-3 h-3" />
              <span>Até {promoText}</span>
            </div>
          </div>
        ) : isActive && isFreeBreakfast3Nights ? (
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-r from-emerald-700 via-emerald-600 to-emerald-700 text-white py-1.5 px-3 flex items-center justify-between font-semibold shadow-md">
            <div className="flex items-center gap-1.5 text-xs truncate pr-2">
              <Coffee className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Café grátis em estadias de 3+ diárias</span>
            </div>
            <div className="text-[10px] font-extrabold bg-white/20 px-2 py-0.5 rounded-full shrink-0">
              3+ DIÁRIAS
            </div>
          </div>
        ) : isActive && (includesCafe || hasCafe(amenities) || promoBadgeText) ? (
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 text-stone-950 py-1.5 px-3 flex items-center justify-between font-semibold shadow-md">
            <div className="flex items-center gap-1.5 text-xs truncate pr-2">
              <Coffee className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {promoBadgeText
                  ? promoBadgeText
                  : includesCafe || hasBreakfastPrice
                  ? "Café da manhã incluso"
                  : "Opção com café da manhã"}
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px] font-bold bg-black/15 px-2 py-0.5 rounded-full shrink-0">
              <Clock className="w-3 h-3" />
              <span>Até {promoText}</span>
            </div>
          </div>
        ) : null}
      </div>

      <CardContent className="p-5 sm:p-6 flex flex-col flex-1">
        <div className="mb-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xl font-bold group-hover:text-amber-600 transition-colors">
              {name}
            </h3>
          </div>
          <div className="flex items-center gap-1 text-muted-foreground mt-0.5">
            <MapPin className="w-3.5 h-3.5 text-amber-600" />
            <span className="text-xs">{location}</span>
          </div>
        </div>

        {/* Descrição individual personalizada para o quarto */}
        {description && (
          <p className="text-xs text-muted-foreground line-clamp-2 mb-3.5 leading-relaxed">
            {description}
          </p>
        )}

        <div className="mb-auto">
          <div className="flex items-center gap-4 text-xs text-muted-foreground mb-3">
            <div className="flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-stone-500" />
              <span>Até {maxGuests} hóspedes</span>
            </div>
          </div>

          {/* Comodidades principais */}
          <div className="flex flex-wrap gap-1.5">
            {otherAmenities.slice(0, 3).map((amenity, index) => (
              <Badge key={index} variant="secondary" className="text-[11px] font-normal py-0.5 px-2">
                {amenity}
              </Badge>
            ))}
            {otherAmenities.length > 3 && (
              <span className="text-[11px] text-muted-foreground self-center">
                +{otherAmenities.length - 3} mais
              </span>
            )}
          </div>

          {isActive && isBlackFridayRoom && (
            <div className="mt-3 p-2.5 rounded-lg bg-stone-950 text-white border border-amber-500/40 shadow-sm">
              <p className="text-[11px] font-extrabold text-amber-400 uppercase tracking-wide flex items-center gap-1">
                🔥 Black Friday Center Plaza
              </p>
              <p className="text-[11px] text-stone-200 leading-snug mt-0.5">
                Na compra de 2 diárias, a <strong className="text-amber-300">3ª diária sai por nossa conta</strong>! Válido até {promoText} para reservas de <strong>01/01 a 28/02</strong>.
              </p>
            </div>
          )}

          {isActive && isFreeBreakfast3Nights && (
            <div className="mt-3 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100 border border-emerald-300 dark:border-emerald-700/60 shadow-sm">
              <p className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide flex items-center gap-1">
                <Coffee className="w-3.5 h-3.5 shrink-0" />
                Café da Manhã Grátis (3+ Diárias)
              </p>
              <p className="text-[11px] text-emerald-800 dark:text-emerald-200 leading-snug mt-0.5">
                A partir de <strong>3 diárias</strong>, todos os dias saem com <strong>café da manhã por nossa conta</strong>!
              </p>
            </div>
          )}
        </div>

        <div className="mt-5 pt-3.5 border-t border-border/80">
          <div className="flex items-center justify-between mb-3">
            <div>
              {/* Preço de âncora cortado (-25% off) */}
              <div className="flex items-center gap-1.5 leading-none mb-1">
                <span className="text-xs sm:text-sm text-muted-foreground line-through font-medium">
                  R$ {Math.round(displayPrice / 0.75).toLocaleString("pt-BR")}
                </span>
                <span className="text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                  -25% OFF
                </span>
              </div>
              <div className="flex items-baseline">
                <span className={`text-2xl sm:text-3xl font-extrabold ${!isActive ? "text-muted-foreground" : "text-primary"}`}>
                  R$ {fmtBrl(displayPrice)}
                </span>
                <span className="text-xs text-muted-foreground ml-1 font-medium">/noite</span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5 font-medium">
                {includesCafe
                  ? "✓ Com café da manhã incluso"
                  : hasBreakfastPrice
                  ? `✓ Com café da manhã • Sem café: R$ ${fmtBrl(Number(price))}`
                  : "Tarifa sem café • Opção c/ café na reserva"}
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <Button
              variant="outline"
              className="flex-1 text-xs sm:text-sm cursor-pointer hover:bg-stone-100 dark:hover:bg-stone-800"
              onClick={(e) => {
                e.stopPropagation();
                goToDetails();
              }}
            >
              Ver Detalhes
            </Button>
            {isActive ? (
              <Button
                className={`flex-1 text-xs sm:text-sm cursor-pointer font-bold shadow-md ${
                  isBlackFridayRoom
                    ? "bg-stone-950 hover:bg-stone-900 text-amber-400 border border-amber-400/60"
                    : "bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-stone-950"
                }`}
                onClick={(e) => {
                  e.stopPropagation();
                  gtmEvent("click_reservar", { quarto: name, preco: price, black_friday: isBlackFridayRoom });
                  goToDetails();
                }}
              >
                {isBlackFridayRoom ? "🔥 Aproveitar Oferta" : "Reservar"}
              </Button>
            ) : (
              <Button
                className="flex-1 text-xs sm:text-sm bg-rose-100 text-rose-700 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 cursor-not-allowed"
                disabled
                onClick={(e) => e.stopPropagation()}
              >
                Esgotado
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default AccommodationCard;
