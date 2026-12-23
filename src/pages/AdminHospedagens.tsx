import React, { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { roomService, customRatesService, roomBlocksService, reservationService } from "@/services/api";
import type { RoomType, CustomRate, RoomBlock, Reservation } from "@/services/api";
import { getTailoredRoomDescription } from "@/hooks/useRooms";
import ImageUpload from "@/components/admin/ImageUpload";
import AdminLayout from "@/components/admin/AdminLayout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { format, addDays, subDays, parseISO, isWeekend } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Plus, Search, Edit, Trash2, Bed, Loader2, X,
  CheckCircle, XCircle, LayoutGrid, List, RefreshCw,
  DollarSign, CheckSquare, Square, Layers, Power, PowerOff,
  Calendar, Lock, Unlock, Users, ChevronLeft, ChevronRight, CalendarDays, ShieldAlert, Building2, Sparkles,
  Eye, EyeOff, Coffee
} from "lucide-react";

const BED_TYPE_OCCUPANCY: Record<string, number> = {
  "Solteiro": 1,
  "Casal": 2,
  "Queen": 2,
  "King": 2,
  "Triplo": 3,
  "Quádruplo": 4,
};

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const EMPTY_ROOM = {
  hotel_id: "", name: "", description: "", size_sqm: "",
  bed_type: "", bed_count: 1, max_occupancy: 2, total_units: 1,
  bathroom_type: "", smoking_allowed: false, price_per_night: "", room_number: "",
  stripe_price_id: "",
  breakfast_mode: "none" as "none" | "included" | "optional",
  breakfast_price: "",
  promo_badge_text: "",
  black_friday_promo: false,
  free_breakfast_3nights: false,
  amenities: [] as string[],
};

const AMENITIES_OPTIONS = [
  "Ar condicionado", "TV", "Wi-Fi", "Frigobar", "Hidromassagem",
  "Varanda", "Cofre", "Secador de Cabelo", "Banheira", "Vista para o Mar",
  "Café da manhã"
];

const fmtCurrency = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

export default function AdminHospedagens() {
  const [rooms,        setRooms]        = useState<RoomType[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [saving,       setSaving]       = useState(false);
  const [togglingId,   setTogglingId]   = useState<number | null>(null);
  const [search,       setSearch]       = useState("");
  const [viewMode,     setViewMode]     = useState<"grid" | "list">("grid");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive">("all");
  const [roomModal,    setRoomModal]    = useState<"create" | "edit" | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<RoomType | null>(null);
  const [roomForm,     setRoomForm]     = useState(EMPTY_ROOM);
  const [imageFiles,   setImageFiles]   = useState<File[]>([]);
  const [existingImages, setExistingImages] = useState<{id: number; url: string}[]>([]);

  // Availability, Rates, Reservations States
  const [rates, setRates] = useState<CustomRate[]>([]);
  const [blocks, setBlocks] = useState<RoomBlock[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);

  // Mini Calendar Grid Controls for the selected edit room
  const [gridStartDate, setGridStartDate] = useState<Date>(new Date());
  const [selectedGridDate, setSelectedGridDate] = useState<Date>(new Date());

  // Form States for daily pricing/block inside edit room modal
  const [dailyPriceInput, setDailyPriceInput] = useState<string>("");
  const [dailyPriceLabel, setDailyPriceLabel] = useState<string>("");
  const [dailyPriceEnd, setDailyPriceEnd] = useState<string>("");
  const [dailyBlockReason, setDailyBlockReason] = useState<string>("");
  const [dailyBlockEnd, setDailyBlockEnd] = useState<string>("");
  
  const [savingDailyRate, setSavingDailyRate] = useState(false);
  const [savingDailyBlock, setSavingDailyBlock] = useState(false);

  // Selection & Bulk Operations State
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [batchProcessing, setBatchProcessing] = useState(false);
  const [bulkPriceModalOpen, setBulkPriceModalOpen] = useState(false);
  const [bulkPriceInput, setBulkPriceInput] = useState("");
  const [defaultBreakfastPrice, setDefaultBreakfastPrice] = useState("35");
  const [savingBreakfast, setSavingBreakfast] = useState(false);

  const handleSaveDefaultBreakfast = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(defaultBreakfastPrice);
    if (isNaN(parsed) || parsed < 0) {
      toast.error("Informe um valor válido para o café da manhã");
      return;
    }
    setSavingBreakfast(true);
    try {
      const token = localStorage.getItem("admin_token");
      const res = await fetch("/api/settings/default_breakfast_price", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`,
        },
        body: JSON.stringify({ value: String(parsed) }),
      });
      if (!res.ok) throw new Error();
      toast.success(`Valor do café da manhã atualizado para R$ ${parsed.toLocaleString("pt-BR")}!`);
    } catch {
      toast.error("Erro ao salvar valor do café da manhã");
    } finally {
      setSavingBreakfast(false);
    }
  };

  const loadRooms = useCallback(async () => {
    fetch("/api/settings/default_breakfast_price")
      .then(r => r.json())
      .then(d => {
        if (d.value !== undefined && d.value !== null && String(d.value).trim() !== "") {
          setDefaultBreakfastPrice(String(d.value));
        }
      })
      .catch(() => {});
    setLoading(true);
    try {
      let data: RoomType[];
      try {
        data = await roomService.getAllAdmin();
      } catch {
        data = await roomService.getAll();
      }
      setRooms(data.map(r => ({ ...r, is_active: (r.is_active === undefined || r.is_active === 1) ? 1 : 0 })));

      // Load rates, blocks, reservations concurrently
      const [ratesData, blocksData, reservationsData] = await Promise.all([
        customRatesService.getAll().catch(() => []),
        roomBlocksService.getAll().catch(() => []),
        reservationService.getAll().catch(() => []),
      ]);
      setRates(ratesData);
      setBlocks(blocksData);
      setReservations(reservationsData);
    } catch {
      toast.error("Erro ao carregar quartos e dados de disponibilidade");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadRooms(); }, [loadRooms]);

  const toggleSelectRoom = (id: number) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = (filteredRooms: RoomType[]) => {
    const filteredIds = filteredRooms.map(r => r.id);
    const allSelected = filteredIds.length > 0 && filteredIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !filteredIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleBatchStatus = async (is_active: number) => {
    if (selectedIds.length === 0) return;
    setBatchProcessing(true);
    try {
      const res = await roomService.batchUpdateStatus(selectedIds, is_active);
      toast.success(res.message || `${selectedIds.length} quarto(s) atualizado(s)!`);
      setSelectedIds([]);
      loadRooms();
    } catch (err: any) {
      toast.error(err.message || "Erro ao atualizar status dos quartos selecionados");
    } finally {
      setBatchProcessing(false);
    }
  };

  const handleBatchPriceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = parseFloat(bulkPriceInput);
    if (isNaN(price) || price < 0) {
      toast.error("Informe um preço válido maior ou igual a zero");
      return;
    }
    if (selectedIds.length === 0) return;

    setBatchProcessing(true);
    try {
      const res = await roomService.batchUpdatePrice(selectedIds, price);
      toast.success(res.message || `Preço atualizado para ${selectedIds.length} quarto(s)!`);
      setBulkPriceModalOpen(false);
      setBulkPriceInput("");
      setSelectedIds([]);
      loadRooms();
    } catch (err: any) {
      toast.error(err.message || "Erro ao atualizar preços dos quartos selecionados");
    } finally {
      setBatchProcessing(false);
    }
  };

  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!confirm(`Tem certeza que deseja excluir os ${selectedIds.length} quarto(s) selecionados?\n\nQuartos que possuírem reservas ativas serão desativados automaticamente em vez de excluídos.`)) return;

    setBatchProcessing(true);
    try {
      const res = await roomService.batchDelete(selectedIds);
      toast.success(res.message || "Exclusão em massa concluída!");
      setSelectedIds([]);
      loadRooms();
    } catch (err: any) {
      toast.error(err.message || "Erro ao excluir quartos selecionados");
    } finally {
      setBatchProcessing(false);
    }
  };

  const toggleAvailability = async (room: RoomType) => {
    setTogglingId(room.id);
    const newVal = room.is_active === 1 ? 0 : 1;
    try {
      await roomService.updateAvailability(room.id, newVal);
      setRooms(prev => prev.map(r => r.id === room.id ? { ...r, is_active: newVal } : r));
      toast.success(newVal === 1 ? `"${room.name}" disponível para reserva` : `"${room.name}" marcado como esgotado`);
    } catch (err: any) {
      toast.error(err.message || "Erro ao alterar disponibilidade");
    } finally {
      setTogglingId(null);
    }
  };

  const toggleVisibility = async (room: RoomType) => {
    setTogglingId(room.id);
    const isCurrentlyVisible = room.is_visible !== 0 && room.is_visible !== false;
    const newVal = isCurrentlyVisible ? 0 : 1;
    try {
      await roomService.updateVisibility(room.id, newVal);
      setRooms(prev => prev.map(r => r.id === room.id ? { ...r, is_visible: newVal } : r));
      toast.success(newVal === 1 ? `"${room.name}" visível no site` : `"${room.name}" ocultado do site`);
    } catch (err: any) {
      toast.error(err.message || "Erro ao alterar visibilidade");
    } finally {
      setTogglingId(null);
    }
  };

  const toggleBlackFriday = async (room: RoomType) => {
    setTogglingId(room.id);
    const isCurrentlyBf = Number(room.black_friday_promo) === 1;
    const newVal = isCurrentlyBf ? 0 : 1;
    try {
      await roomService.update(room.id, { black_friday_promo: newVal } as any);
      setRooms(prev => prev.map(r => r.id === room.id ? { ...r, black_friday_promo: newVal } : r));
      toast.success(newVal === 1 ? `Black Friday (3ª Diária Grátis) ativada em "${room.name}"!` : `Black Friday desativada em "${room.name}"`);
    } catch (err: any) {
      toast.error(err.message || "Erro ao alterar promoção Black Friday");
    } finally {
      setTogglingId(null);
    }
  };

  const toggleFreeBreakfast3Nights = async (room: RoomType) => {
    setTogglingId(room.id);
    const isCurrentlyActive = Number(room.free_breakfast_3nights) === 1;
    const newVal = isCurrentlyActive ? 0 : 1;
    try {
      await roomService.update(room.id, { free_breakfast_3nights: newVal } as any);
      setRooms(prev => prev.map(r => r.id === room.id ? { ...r, free_breakfast_3nights: newVal } : r));
      toast.success(
        newVal === 1
          ? `Café Grátis (3+ diárias) ativado em "${room.name}"!`
          : `Café Grátis (3+ diárias) desativado em "${room.name}"`
      );
    } catch (err: any) {
      toast.error(err.message || "Erro ao alterar promoção de café grátis");
    } finally {
      setTogglingId(null);
    }
  };

  const fmtDate = (dStr: string) => {
    if (!dStr) return "";
    const parts = dStr.split("T")[0].split("-");
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return dStr;
  };

  const getPriceForDate = (room: RoomType | null, dateStr: string) => {
    if (!room) return { price: 0, isCustom: false, rate: null };
    const sortedRates = [...rates].sort((a, b) => {
      const aRoom = a.room_type_id !== null ? 1 : 0;
      const bRoom = b.room_type_id !== null ? 1 : 0;
      if (aRoom !== bRoom) return bRoom - aRoom;
      return (b.id || 0) - (a.id || 0);
    });

    const match = sortedRates.find(r => {
      const isTarget = r.room_type_id === room.id || r.room_type_id === null;
      const start = r.start_date.split("T")[0];
      const end = r.end_date.split("T")[0];
      return isTarget && dateStr >= start && dateStr <= end;
    });

    return match 
      ? { price: Number(match.price_per_night), isCustom: true, rate: match } 
      : { price: Number(room.price_per_night || 0), isCustom: false, rate: null };
  };

  const getBlockForDate = (room: RoomType | null, dateStr: string) => {
    if (!room) return { blocked: false, reason: "", block: null };
    if (room.is_active === 0) {
      return { blocked: true, reason: "Acomodação inativa no painel principal", block: null };
    }
    const match = blocks.find(b => {
      const isTarget = b.room_type_id === room.id || b.room_type_id === null;
      const start = b.start_date.split("T")[0];
      const end = b.end_date.split("T")[0];
      return isTarget && dateStr >= start && dateStr <= end;
    });

    return match 
      ? { blocked: true, reason: match.reason || (match.room_type_id ? "Quarto bloqueado" : "Bloqueio geral"), block: match } 
      : { blocked: false, reason: "", block: null };
  };

  const getBookedCountForDate = (roomId: number, dateStr: string) => {
    return reservations.filter(r => {
      if (r.room_type_id !== roomId) return false;
      if (r.status === 'cancelled') return false;
      const start = r.check_in_date.split("T")[0];
      const end = r.check_out_date.split("T")[0];
      return dateStr >= start && dateStr < end;
    }).length;
  };

  const handleGridDateSelect = (date: Date) => {
    setSelectedGridDate(date);
    const dateStr = format(date, "yyyy-MM-dd");
    if (selectedRoom) {
      const { price, rate } = getPriceForDate(selectedRoom, dateStr);
      setDailyPriceInput(price.toString());
      setDailyPriceLabel(rate?.label || "");
    }
    setDailyPriceEnd(dateStr);
    setDailyBlockEnd(dateStr);
  };

  const handleDailyPriceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom || !dailyPriceInput || !dailyPriceEnd) return;
    const price = parseFloat(dailyPriceInput);
    if (isNaN(price) || price < 0) {
      toast.error("Preço inválido");
      return;
    }
    const startDate = format(selectedGridDate, "yyyy-MM-dd");
    if (startDate > dailyPriceEnd) {
      toast.error("Data inicial não pode ser maior que a data final");
      return;
    }

    setSavingDailyRate(true);
    try {
      await customRatesService.create({
        room_type_ids: [selectedRoom.id],
        start_date: startDate,
        end_date: dailyPriceEnd,
        price_per_night: price,
        label: dailyPriceLabel || undefined
      });
      toast.success("Tarifa aplicada para a data selecionada!");
      loadRooms();
    } catch (err: any) {
      toast.error(err.message || "Erro ao salvar tarifa");
    } finally {
      setSavingDailyRate(false);
    }
  };

  const handleDailyBlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom || !dailyBlockEnd) return;
    const startDate = format(selectedGridDate, "yyyy-MM-dd");
    if (startDate > dailyBlockEnd) {
      toast.error("Data inicial não pode ser maior que a data final");
      return;
    }

    setSavingDailyBlock(true);
    try {
      await roomBlocksService.create({
        room_type_ids: [selectedRoom.id],
        start_date: startDate,
        end_date: dailyBlockEnd,
        reason: dailyBlockReason || undefined
      });
      toast.success("Bloqueio aplicado para a data selecionada!");
      loadRooms();
    } catch (err: any) {
      toast.error(err.message || "Erro ao salvar bloqueio");
    } finally {
      setSavingDailyBlock(false);
    }
  };

  const handleDeleteDailyRateRule = async (rateId: number) => {
    try {
      await customRatesService.delete(rateId);
      toast.success("Tarifa removida!");
      loadRooms();
    } catch {
      toast.error("Erro ao remover tarifa");
    }
  };

  const handleDeleteDailyBlockRule = async (blockId: number) => {
    try {
      await roomBlocksService.delete(blockId);
      toast.success("Bloqueio removido!");
      loadRooms();
    } catch {
      toast.error("Erro ao remover bloqueio");
    }
  };

  const openCreateRoom = () => {
    setRoomForm(EMPTY_ROOM);
    setImageFiles([]);
    setExistingImages([]);
    setRoomModal("create");
  };

  const openEditRoom   = (r: RoomType) => {
    setSelectedRoom(r);
    let am: string[] = [];
    if (Array.isArray(r.amenities)) am = r.amenities;
    else if (typeof r.amenities === 'string') {
      try { am = JSON.parse(r.amenities); } catch { am = []; }
    }

    const hasCafeAmenity = am.some(a => typeof a === "string" && a.toLowerCase().includes("café"));
    const initialBreakfastMode: "none" | "included" | "optional" =
      r.breakfast_mode === "included" || r.breakfast_mode === "optional" || r.breakfast_mode === "none"
        ? r.breakfast_mode
        : (hasCafeAmenity ? "included" : "none");

    setRoomForm({
      stripe_price_id: r.stripe_price_id || "",
      hotel_id: String(r.hotel_id ?? ""), 
      name: r.name ?? "", 
      description: r.description || getTailoredRoomDescription(r.name ?? ""),
      size_sqm: String(r.size_sqm ?? ""), bed_type: r.bed_type ?? "", bed_count: r.bed_count ?? 1,
      max_occupancy: r.max_occupancy ?? 2, total_units: r.total_units ?? 1, bathroom_type: r.bathroom_type ?? "",
      smoking_allowed: r.smoking_allowed ?? false, price_per_night: String(r.price_per_night ?? ""),
      room_number: r.room_number ?? "",
      breakfast_mode: initialBreakfastMode,
      breakfast_price: r.breakfast_price != null ? String(r.breakfast_price) : "",
      promo_badge_text: r.promo_badge_text ?? "",
      black_friday_promo: Number(r.black_friday_promo) === 1,
      free_breakfast_3nights: Number(r.free_breakfast_3nights) === 1,
      amenities: am,
    });

    const todayStr = format(new Date(), "yyyy-MM-dd");
    setDailyPriceInput(String(r.price_per_night ?? ""));
    setDailyPriceLabel("");
    setDailyPriceEnd(todayStr);
    setDailyBlockReason("");
    setDailyBlockEnd(todayStr);
    setSelectedGridDate(new Date());

    setExistingImages(r.images || []);
    setImageFiles([]);
    setRoomModal("edit");
  };

  const handleBedTypeChange = (value: string) => {
    const maxOcc = BED_TYPE_OCCUPANCY[value] || roomForm.max_occupancy;
    setRoomForm(p => ({ ...p, bed_type: value, max_occupancy: maxOcc }));
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedBfPrice = roomForm.breakfast_mode === "included" && roomForm.breakfast_price !== ""
        ? parseFloat(roomForm.breakfast_price)
        : null;

      const syncedAmenities = roomForm.breakfast_mode === "included"
        ? Array.from(new Set([...roomForm.amenities, "Café da manhã"]))
        : roomForm.amenities.filter(a => !a.toLowerCase().includes("café da manhã") && !a.toLowerCase().includes("cafe da manha"));

      const payload = {
        hotel_id: parseInt(roomForm.hotel_id) || 1, name: roomForm.name,
        description: roomForm.description, size_sqm: parseFloat(roomForm.size_sqm) || 0,
        bed_type: roomForm.bed_type, bed_count: Number(roomForm.bed_count),
        max_occupancy: Number(roomForm.max_occupancy), total_units: Number(roomForm.total_units), bathroom_type: roomForm.bathroom_type,
        smoking_allowed: roomForm.smoking_allowed, price_per_night: parseFloat(roomForm.price_per_night),
        capacity: Number(roomForm.max_occupancy),
        amenities: syncedAmenities,
        stripe_price_id: roomForm.stripe_price_id || undefined,
        breakfast_mode: roomForm.breakfast_mode === "included" ? "included" : "none",
        breakfast_price: parsedBfPrice !== null && !isNaN(parsedBfPrice) ? parsedBfPrice : null,
        promo_badge_text: roomForm.promo_badge_text.trim() || null,
        black_friday_promo: roomForm.black_friday_promo ? 1 : 0,
        free_breakfast_3nights: roomForm.breakfast_mode === "included" && roomForm.free_breakfast_3nights ? 1 : 0,
      };

      if (roomModal === "create") {
        const room = await roomService.create(payload);
        for (const file of imageFiles) {
          const base64 = await fileToBase64(file);
          await roomService.uploadImage(room.id, base64, file.type);
        }
        toast.success("Quarto criado!");
      } else {
        await roomService.update(selectedRoom!.id, payload);
        for (const file of imageFiles) {
          const base64 = await fileToBase64(file);
          await roomService.uploadImage(selectedRoom!.id, base64, file.type);
        }
        toast.success("Quarto atualizado!");
      }
      setRoomModal(null);
      loadRooms();
    } catch (err) {
      toast.error(`Erro: ${err instanceof Error ? err.message : "desconhecido"}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteImage = async (imageId: number) => {
    if (!confirm("Excluir imagem?")) return;

    // Remoção otimista: remove da UI antes da chamada à API
    const previous = existingImages;
    setExistingImages(prev => prev.filter(i => i.id !== imageId));

    try {
      await roomService.deleteImage(imageId);
      toast.success("Imagem removida");
    } catch (err) {
      // Falhou: restaura a imagem na lista
      setExistingImages(previous);
      toast.error("Erro ao excluir imagem. Tente novamente.");
    }
  };

  const handleDeleteRoom = async (r: RoomType) => {
    if (!confirm(`Excluir "${r.name}"?\nSe houver reservas ativas, o quarto será desativado em vez de excluído.`)) return;
    try {
      await roomService.delete(r.id);
      toast.success("Quarto excluído com sucesso!");
      loadRooms();
    } catch (err: any) {
      if (err?.message?.includes("reservas") || err?.message?.includes("400")) {
        await roomService.update(r.id, { ...r, is_active: 0 });
        toast.success("Quarto tem reservas ativas — foi desativado em vez de excluído.");
        loadRooms();
      } else {
        toast.error("Erro ao excluir quarto");
      }
    }
  };

  const filtered = rooms.filter(r => {
    const t = search.toLowerCase();
    const matchSearch = !t || r.name?.toLowerCase().includes(t) || r.room_number?.toLowerCase().includes(t);
    const matchStatus = filterStatus === "all" ? true : filterStatus === "active" ? r.is_active === 1 : r.is_active === 0;
    return matchSearch && matchStatus;
  });

  const activeCount   = rooms.filter(r => (r.is_active === 1 || r.is_active === true)).length;
  const inactiveCount = rooms.length - activeCount;
  const allFilteredSelected = filtered.length > 0 && filtered.every(r => selectedIds.includes(r.id));

  return (
    <AdminLayout
      headerRight={
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadRooms} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
          <Button size="sm" onClick={openCreateRoom}>
            <Plus className="h-4 w-4 mr-1.5" /> Novo Quarto
          </Button>
        </div>
      }
    >
      <div className="space-y-5 pb-20">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Hospedagens</h2>
          <p className="text-muted-foreground text-sm mt-0.5">Gerencie a disponibilidade e altere quartos individualmente ou em massa</p>
        </div>

        <Card className="border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20">
          <CardContent className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-400">
                <Coffee className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold">Valor Padrão do Café da Manhã (Adicional por Diária)</h3>
                <p className="text-xs text-muted-foreground">
                  Valor somado automaticamente na calculadora dos quartos quando o cliente marca &ldquo;Incluir café da manhã&rdquo;.
                </p>
              </div>
            </div>
            <form onSubmit={handleSaveDefaultBreakfast} className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-36">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">R$</span>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={defaultBreakfastPrice}
                  onChange={e => setDefaultBreakfastPrice(e.target.value)}
                  className="pl-8 h-9 text-sm font-semibold bg-background"
                  placeholder="35.00"
                  required
                />
              </div>
              <Button type="submit" size="sm" disabled={savingBreakfast} className="h-9 bg-amber-600 hover:bg-amber-700 text-white shrink-0">
                {savingBreakfast ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar Valor"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="grid gap-4 grid-cols-3">
          {[
            { label: "Total de Quartos", value: rooms.length,    icon: Bed,          color: "text-muted-foreground" },
            { label: "Disponíveis",      value: activeCount,     icon: CheckCircle,  color: "text-green-600" },
            { label: "Indisponíveis",    value: inactiveCount,   icon: XCircle,      color: "text-red-500" },
          ].map(s => (
            <Card key={s.label}>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                  <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
                </div>
                <s.icon className={`h-8 w-8 ${s.color}`} />
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
          <div className="flex gap-2 flex-wrap items-center">
            <Button
              variant="outline"
              size="sm"
              onClick={() => toggleSelectAll(filtered)}
              className="h-9 gap-1.5"
            >
              {allFilteredSelected ? <CheckSquare className="h-4 w-4 text-primary" /> : <Square className="h-4 w-4" />}
              <span>{allFilteredSelected ? "Desmarcar Todos" : "Selecionar Todos"}</span>
            </Button>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input className="pl-9 w-52 h-9" placeholder="Buscar por nome ou nº..." value={search} onChange={e => setSearch(e.target.value)} />
              {search && <button className="absolute right-3 top-1/2 -translate-y-1/2" onClick={() => setSearch("")}><X className="h-3.5 w-3.5 text-muted-foreground" /></button>}
            </div>
            {(["all", "active", "inactive"] as const).map(s => (
              <Button key={s} size="sm" variant={filterStatus === s ? "default" : "outline"} onClick={() => setFilterStatus(s)} className="h-9">
                {s === "all" ? `Todos (${rooms.length})` : s === "active" ? `Disponíveis (${activeCount})` : `Inativos (${inactiveCount})`}
              </Button>
            ))}
          </div>
          <div className="flex items-center border rounded-md overflow-hidden">
            {(["grid", "list"] as const).map(m => (
              <button key={m} onClick={() => setViewMode(m)}
                className={`p-2 transition-colors ${viewMode === m ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
                {m === "grid" ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <Bed className="h-10 w-10 mx-auto mb-2 opacity-30" />
            <p>{search ? "Nenhum quarto encontrado." : "Nenhum quarto cadastrado."}</p>
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {filtered.map(room => {
              const isSelected = selectedIds.includes(room.id);
              return (
                <div
                  key={room.id}
                  className={`relative rounded-lg border p-3 transition-all ${
                    isSelected ? "ring-2 ring-primary border-primary bg-primary/5" : room.is_active === 1 ? "bg-white hover:border-primary/50" : "bg-muted/30 opacity-70"
                  }`}
                >
                  <div className="absolute top-2 left-2 z-10">
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleSelectRoom(room.id)}
                      className="bg-white dark:bg-card shadow"
                    />
                  </div>
                  <div className="w-full h-20 rounded-md bg-muted overflow-hidden mb-2 relative">
                    {room.images?.[0] ? (
                      <img src={room.images[0].url} alt={room.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center"><Bed className="h-6 w-6 text-muted-foreground/40" /></div>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {room.room_number && <p className="text-[10px] font-mono text-muted-foreground">Nº {room.room_number}</p>}
                    <p className="text-xs font-semibold leading-tight line-clamp-1">{room.name}</p>
                    <p className="text-xs text-muted-foreground">{fmtCurrency(room.price_per_night)}/noite</p>
                    <p className={`text-[10px] font-medium ${room.breakfast_mode === "included" ? "text-emerald-600" : "text-muted-foreground/80"}`}>
                      {room.breakfast_mode === "included" ? "Com café da manhã" : "Sem café da manhã"}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {room.total_units || 1} unidade{(room.total_units || 1) !== 1 ? "s" : ""} · máx {room.max_occupancy ?? (room as any).capacity} hóspede{(room.max_occupancy ?? (room as any).capacity) !== 1 ? "s" : ""}
                    </p>
                  </div>
                  <div className="space-y-1.5 mt-2 pt-2 border-t text-[11px]">
                    {/* Disponibilidade para reserva (Ativo vs Esgotado) */}
                    <div className="flex items-center justify-between">
                      <span className={`font-medium ${room.is_active === 1 ? "text-green-600" : "text-amber-600 font-semibold"}`}>
                        {room.is_active === 1 ? "Disponível" : "Esgotado"}
                      </span>
                      {togglingId === room.id
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                        : <Switch checked={room.is_active === 1} onCheckedChange={() => toggleAvailability(room)} className="scale-75" title={room.is_active === 1 ? "Marcar como Esgotado" : "Marcar como Disponível"} />
                      }
                    </div>

                    {/* Visibilidade no site (Visível vs Oculto) */}
                    <div className="flex items-center justify-between">
                      <span className={`font-medium flex items-center gap-1 ${room.is_visible !== 0 && room.is_visible !== false ? "text-blue-600" : "text-stone-400"}`}>
                        {room.is_visible !== 0 && room.is_visible !== false ? (
                          <><Eye className="w-3 h-3" /> No catálogo</>
                        ) : (
                          <><EyeOff className="w-3 h-3 text-red-500" /> <span className="text-red-500 font-bold">Oculto</span></>
                        )}
                      </span>
                      {togglingId === room.id
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                        : <Switch checked={room.is_visible !== 0 && room.is_visible !== false} onCheckedChange={() => toggleVisibility(room)} className="scale-75" title={room.is_visible !== 0 && room.is_visible !== false ? "Ocultar do catálogo" : "Exibir no catálogo"} />
                      }
                    </div>

                    {/* Promoção Black Friday (3ª Diária Grátis) */}
                    <div className="flex items-center justify-between pt-0.5">
                      <span className={`font-medium flex items-center gap-1 ${Number(room.black_friday_promo) === 1 ? "text-amber-600 font-bold" : "text-stone-400"}`}>
                        <Sparkles className="w-3 h-3" /> Black Friday (3ª Grátis)
                      </span>
                      {togglingId === room.id
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                        : <Switch checked={Number(room.black_friday_promo) === 1} onCheckedChange={() => toggleBlackFriday(room)} className="scale-75" title="Ativar/Desativar Black Friday: 3ª Diária por nossa conta (01/01 a 28/02)" />
                      }
                    </div>

                    {/* Promoção Café da Manhã Grátis (3+ diárias) — apenas para quartos Com Café */}
                    {room.breakfast_mode === "included" && (
                      <div className="flex items-center justify-between pt-0.5">
                        <span className={`font-medium flex items-center gap-1 ${Number(room.free_breakfast_3nights) === 1 ? "text-emerald-600 font-bold" : "text-stone-400"}`}>
                          <Coffee className="w-3 h-3" /> Café Grátis (3+ noites)
                        </span>
                        {togglingId === room.id
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                          : <Switch checked={Number(room.free_breakfast_3nights) === 1} onCheckedChange={() => toggleFreeBreakfast3Nights(room)} className="scale-75" title="Ativar/Desativar Café da Manhã Grátis para estadias a partir de 3 diárias" />
                        }
                      </div>
                    )}
                  </div>
                  <div className="flex gap-1 mt-2">
                    <Button variant="ghost" size="icon" className="h-6 w-6 flex-1" onClick={() => openEditRoom(room)}><Edit className="h-3 w-3" /></Button>
                    <Button variant="ghost" size="icon" className="h-6 w-6 flex-1 text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => handleDeleteRoom(room)}><Trash2 className="h-3 w-3" /></Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-3 py-2.5 w-10 text-center">
                    <Checkbox
                      checked={allFilteredSelected}
                      onCheckedChange={() => toggleSelectAll(filtered)}
                    />
                  </th>
                  {["Nº", "Nome", "Cama", "Hóspedes", "Unidades", "Preço/noite", "Disponível", "No Site", "Ações"].map(h => (
                    <th key={h} className={`px-4 py-2.5 text-xs font-medium text-muted-foreground ${["Disponível", "No Site"].includes(h) ? "text-center" : h === "Ações" ? "text-right" : "text-left"}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map(room => {
                  const isSelected = selectedIds.includes(room.id);
                  return (
                    <tr key={room.id} className={`transition-colors ${isSelected ? "bg-primary/5" : room.is_active === 1 ? "hover:bg-muted/20" : "bg-muted/10 opacity-70"}`}>
                      <td className="px-3 py-2.5 text-center">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleSelectRoom(room.id)}
                        />
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{room.room_number || `#${room.id}`}</td>
                      <td className="px-4 py-2.5 font-medium">{room.name}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">{room.bed_type || "—"}</td>
                      <td className="px-4 py-2.5 text-xs">{room.max_occupancy ?? (room as any).capacity}</td>
                      <td className="px-4 py-2.5 text-xs">{room.total_units || 1}</td>
                      <td className="px-4 py-2.5 text-xs font-medium">{fmtCurrency(room.price_per_night)}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-center">
                          {togglingId === room.id
                            ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                            : <Switch checked={room.is_active === 1} onCheckedChange={() => toggleAvailability(room)} title={room.is_active === 1 ? "Marcar como Esgotado" : "Marcar como Disponível"} />
                          }
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-center">
                          {togglingId === room.id
                            ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                            : <Switch checked={room.is_visible !== 0 && room.is_visible !== false} onCheckedChange={() => toggleVisibility(room)} title={room.is_visible !== 0 && room.is_visible !== false ? "Ocultar do catálogo" : "Exibir no catálogo"} />
                          }
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditRoom(room)}><Edit className="h-3.5 w-3.5" /></Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => handleDeleteRoom(room)}><Trash2 className="h-3.5 w-3.5" /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-foreground text-background dark:bg-card dark:text-foreground px-5 py-3 rounded-xl shadow-2xl border flex items-center gap-4 animate-in slide-in-from-bottom duration-200">
          <div className="flex items-center gap-2 pr-3 border-r border-background/20 dark:border-border">
            <Layers className="h-5 w-5 text-primary" />
            <span className="font-semibold text-sm">
              {selectedIds.length} quarto(s) selecionado(s)
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="secondary"
              disabled={batchProcessing}
              onClick={() => handleBatchStatus(1)}
              className="h-8 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white border-0"
            >
              <Power className="h-3.5 w-3.5" />
              Ativar Todos
            </Button>

            <Button
              size="sm"
              variant="secondary"
              disabled={batchProcessing}
              onClick={() => handleBatchStatus(0)}
              className="h-8 gap-1.5 bg-amber-600 hover:bg-amber-700 text-white border-0"
            >
              <PowerOff className="h-3.5 w-3.5" />
              Desativar Todos
            </Button>

            <Button
              size="sm"
              variant="secondary"
              disabled={batchProcessing}
              onClick={() => { setBulkPriceInput(""); setBulkPriceModalOpen(true); }}
              className="h-8 gap-1.5"
            >
              <DollarSign className="h-3.5 w-3.5 text-emerald-500" />
              Alterar Preço
            </Button>

            <Button
              size="sm"
              variant="destructive"
              disabled={batchProcessing}
              onClick={handleBatchDelete}
              className="h-8 gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Excluir
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds([])}
              className="h-8 text-xs hover:bg-background/20 dark:hover:bg-accent"
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}

      <Dialog open={bulkPriceModalOpen} onOpenChange={setBulkPriceModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <DollarSign className="h-5 w-5 text-emerald-600" />
              Alterar Preço em Massa
            </DialogTitle>
            <DialogDescription>
              Defina o novo valor da diária que será aplicado aos {selectedIds.length} quarto(s) selecionado(s).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleBatchPriceSubmit} className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label htmlFor="bulk-price">Novo Valor por Noite (R$)</Label>
              <Input
                id="bulk-price"
                type="number"
                step="0.01"
                min="0"
                placeholder="Ex: 250.00"
                value={bulkPriceInput}
                onChange={e => setBulkPriceInput(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setBulkPriceModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={batchProcessing} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                {batchProcessing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                Aplicar a Todos ({selectedIds.length})
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={roomModal !== null} onOpenChange={() => setRoomModal(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{roomModal === "create" ? "Novo Quarto" : `Editar: ${selectedRoom?.name}`}</DialogTitle>
            <DialogDescription>{roomModal === "create" ? "Configure o novo quarto." : "Atualize as informações."}</DialogDescription>
          </DialogHeader>

          {roomModal === "edit" ? (
            <Tabs defaultValue="general" className="w-full">
              <TabsList className="grid w-full grid-cols-2 mb-4 bg-muted/65 p-1 rounded-md">
                <TabsTrigger value="general" className="flex items-center gap-1.5 py-2">
                  <Edit className="h-4 w-4 text-muted-foreground" />
                  Informações Básicas & Imagens
                </TabsTrigger>
                <TabsTrigger value="calendar" className="flex items-center gap-1.5 py-2">
                  <CalendarDays className="h-4 w-4 text-primary" />
                  Agenda & Disponibilidade Diária
                </TabsTrigger>
              </TabsList>

              <TabsContent value="general">
                <form onSubmit={handleSaveRoom} className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label>Número do Quarto</Label>
                      <Input value={roomForm.room_number} onChange={e => setRoomForm(p => ({ ...p, room_number: e.target.value }))} placeholder="Ex: 101, 201A..." />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Nome / Tipo</Label>
                      <Input value={roomForm.name} onChange={e => setRoomForm(p => ({ ...p, name: e.target.value }))} placeholder="Ex: Suíte Luxo" required />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Preço por Noite (R$)</Label>
                      <Input type="number" step="0.01" min="0" value={roomForm.price_per_night} onChange={e => setRoomForm(p => ({ ...p, price_per_night: e.target.value }))} required />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Tipo de Quarto (Café da Manhã)</Label>
                      <Select
                        value={roomForm.breakfast_mode === "included" ? "included" : "none"}
                        onValueChange={(val: "none" | "included") => setRoomForm(p => ({ ...p, breakfast_mode: val, free_breakfast_3nights: val === "included" ? p.free_breakfast_3nights : false }))}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="included">Com Café da Manhã Incluso</SelectItem>
                          <SelectItem value="none">Sem Café da Manhã</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {roomForm.breakfast_mode === "included" && (
                      <div className="space-y-1.5">
                        <Label className="text-emerald-700 dark:text-emerald-400 font-semibold">Valor do Café para Desconto 3+ Diárias (R$/diária)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Ex: 50.00 (automático: R$ 25 x hóspedes)"
                          value={roomForm.breakfast_price}
                          onChange={e => setRoomForm(p => ({ ...p, breakfast_price: e.target.value }))}
                        />
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label>Faixa Promocional no Card (Opcional)</Label>
                      <Input
                        value={roomForm.promo_badge_text}
                        onChange={e => setRoomForm(p => ({ ...p, promo_badge_text: e.target.value }))}
                        placeholder="Deixe em branco para exibir automático"
                      />
                    </div>
                    <div className="col-span-1 md:col-span-2 p-3.5 rounded-lg border border-amber-500/50 bg-stone-950 text-white flex items-center justify-between gap-4">
                      <div className="space-y-0.5">
                        <div className="text-sm font-bold text-amber-400 flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4" />
                          Promoção Black Friday — 3ª Diária por Nossa Conta
                        </div>
                        <p className="text-xs text-stone-300">
                          Exibe o destaque de Black Friday neste quarto: na compra de 2 diárias, a 3ª diária sai grátis (válido até o fim deste mês para reservas de 01/01 a 28/02) e envia essa condição na mensagem do WhatsApp.
                        </p>
                      </div>
                      <Switch
                        checked={roomForm.black_friday_promo}
                        onCheckedChange={(checked) => setRoomForm(p => ({ ...p, black_friday_promo: checked }))}
                      />
                    </div>
                    {roomForm.breakfast_mode === "included" && (
                      <div className="col-span-1 md:col-span-2 p-3.5 rounded-lg border border-emerald-500/50 bg-emerald-950/90 text-white flex items-center justify-between gap-4">
                        <div className="space-y-0.5">
                          <div className="text-sm font-bold text-emerald-300 flex items-center gap-1.5">
                            <Coffee className="w-4 h-4" />
                            Promoção Café da Manhã Grátis — A partir de 3 Diárias
                          </div>
                          <p className="text-xs text-emerald-100/80">
                            Em reservas a partir de 3 diárias, desconta o valor do café da manhã de todos os dias (café por conta do hotel), exibindo a economia no card, na calculadora e no WhatsApp.
                          </p>
                        </div>
                        <Switch
                          checked={roomForm.free_breakfast_3nights}
                          onCheckedChange={(checked) => setRoomForm(p => ({ ...p, free_breakfast_3nights: checked }))}
                        />
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label>Ocupação Máxima</Label>
                      <Input type="number" min="1" max="20" value={roomForm.max_occupancy} onChange={e => setRoomForm(p => ({ ...p, max_occupancy: Number(e.target.value) }))} required />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Tipo de Cama</Label>
                      <Select value={roomForm.bed_type} onValueChange={handleBedTypeChange}>
                        <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                        <SelectContent>
                          {["Solteiro", "Casal", "Queen", "King", "Triplo", "Quádruplo", "Beliche", "Twin"].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Número de Camas</Label>
                      <Input type="number" min="1" max="10" value={roomForm.bed_count} onChange={e => setRoomForm(p => ({ ...p, bed_count: Number(e.target.value) }))} />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label>Unidades Físicas</Label>
                        <span className="text-[10px] text-muted-foreground">Qtd. em estoque</span>
                      </div>
                      <Input type="number" min="1" max="100" value={roomForm.total_units} onChange={e => setRoomForm(p => ({ ...p, total_units: parseInt(e.target.value) || 1 }))} required />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Área (m²)</Label>
                      <Input type="number" step="0.1" value={roomForm.size_sqm} onChange={e => setRoomForm(p => ({ ...p, size_sqm: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Tipo de Banheiro</Label>
                      <Input value={roomForm.bathroom_type} onChange={e => setRoomForm(p => ({ ...p, bathroom_type: e.target.value }))} placeholder="Ex: Privativo com banheira" />
                    </div>
                    <div className="col-span-2 space-y-1.5">
                      <Label>Descrição</Label>
                      <Textarea rows={3} value={roomForm.description} onChange={e => setRoomForm(p => ({ ...p, description: e.target.value }))} placeholder="Descreva as características..." />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Comodidades</Label>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      {AMENITIES_OPTIONS.map(opt => (
                        <div key={opt} className="flex items-center space-x-2">
                          <Checkbox
                            id={`amenity-${opt}`}
                            checked={roomForm.amenities.includes(opt)}
                            onCheckedChange={(checked) => {
                              setRoomForm(p => ({
                                ...p,
                                amenities: checked ? [...p.amenities, opt] : p.amenities.filter(a => a !== opt)
                              }));
                            }}
                          />
                          <label htmlFor={`amenity-${opt}`} className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">{opt}</label>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Imagens do Quarto</Label>
                    <ImageUpload
                      onFilesChange={setImageFiles}
                      existingImages={existingImages}
                      onDeleteExisting={handleDeleteImage}
                      maxFiles={5}
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1 border-t mt-4">
                    <Button variant="outline" type="button" onClick={() => setRoomModal(null)}>Cancelar</Button>
                    <Button type="submit" disabled={saving}>
                      {saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                      Salvar Alterações
                    </Button>
                  </div>
                </form>
              </TabsContent>

              <TabsContent value="calendar" className="space-y-4 pt-1">
                {selectedRoom && (
                  <div className="space-y-4">
                    {/* Navigation bar for mini calendar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/30 p-2.5 rounded-lg border border-border/50">
                      <div className="text-xs font-semibold text-foreground flex items-center gap-1">
                        <Calendar className="h-4 w-4 text-primary" />
                        Próximos 14 Dias - {selectedRoom.name}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button 
                          variant="outline" 
                          size="icon" 
                          className="h-7 w-7" 
                          type="button"
                          onClick={() => setGridStartDate(p => subDays(p, 7))}
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          className="h-7 px-2.5 text-[10px]"
                          type="button"
                          onClick={() => setGridStartDate(new Date())}
                        >
                          Hoje
                        </Button>
                        <div className="flex items-center gap-1 border rounded-md px-1.5 py-0.5 bg-background text-[10px] h-7">
                          <input 
                            type="date" 
                            value={format(gridStartDate, "yyyy-MM-dd")}
                            onChange={(e) => {
                              const d = parseISO(e.target.value);
                              if (!isNaN(d.getTime())) setGridStartDate(d);
                            }}
                            className="border-0 p-0 focus:outline-none focus:ring-0 bg-transparent w-22 text-[10px] font-semibold"
                          />
                        </div>
                        <Button 
                          variant="outline" 
                          size="icon" 
                          className="h-7 w-7" 
                          type="button"
                          onClick={() => setGridStartDate(p => addDays(p, 7))}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    {/* Horizontal grid of 14 days */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                      {Array.from({ length: 14 }, (_, i) => addDays(gridStartDate, i)).map((date, idx) => {
                        const dateStr = format(date, "yyyy-MM-dd");
                        const isSelected = format(date, "yyyy-MM-dd") === format(selectedGridDate, "yyyy-MM-dd");
                        const { price, isCustom } = getPriceForDate(selectedRoom, dateStr);
                        const { blocked } = getBlockForDate(selectedRoom, dateStr);
                        const booked = getBookedCountForDate(selectedRoom.id, dateStr);
                        const totalUnits = selectedRoom.total_units || 1;
                        const available = Math.max(0, totalUnits - booked);
                        const weekend = isWeekend(date);

                        return (
                          <div 
                            key={idx}
                            onClick={() => handleGridDateSelect(date)}
                            className={`p-2 rounded-lg border text-center cursor-pointer transition-all duration-150 relative ${
                              isSelected 
                                ? "ring-2 ring-primary border-primary bg-primary/5 shadow-sm scale-102" 
                                : blocked
                                ? "bg-rose-50/40 border-rose-100 dark:bg-rose-950/10 dark:border-rose-900/30 hover:bg-rose-100/50"
                                : weekend
                                ? "bg-amber-50/10 border-border/80 hover:bg-muted/40"
                                : "bg-card border-border hover:bg-muted/30"
                            }`}
                          >
                            <div className="text-[10px] font-semibold text-muted-foreground uppercase leading-tight">
                              {format(date, "eee", { locale: ptBR })}
                            </div>
                            <div className="text-xs font-bold text-foreground leading-snug">
                              {format(date, "dd/MM")}
                            </div>

                            <div className="mt-2 space-y-0.5">
                              <div className={`text-[11px] font-bold ${
                                blocked 
                                  ? "text-rose-500 line-through font-normal text-[10px]" 
                                  : isCustom 
                                  ? "text-indigo-600 dark:text-indigo-400" 
                                  : "text-foreground/80"
                              }`}>
                                {blocked ? "Bloq." : `R$ ${Math.round(price)}`}
                              </div>

                              {!blocked && (
                                <div className={`text-[9px] font-medium ${
                                  available === 0 
                                    ? "text-rose-600 dark:text-rose-400 font-semibold" 
                                    : "text-muted-foreground/60"
                                }`}>
                                  {available === 0 ? "Lotado" : `${available} disp`}
                                </div>
                              )}
                            </div>

                            {/* Small dots */}
                            <div className="flex justify-center gap-1 mt-1.5 h-1">
                              {blocked ? (
                                <Lock className="h-2 w-2 text-rose-500" />
                              ) : isCustom ? (
                                <span className="h-1 w-1 rounded-full bg-indigo-500" />
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Inline Editor Panel for the selected day */}
                    <div className="border rounded-lg p-4 bg-muted/10 space-y-4">
                      <div className="flex items-center justify-between border-b pb-2 flex-wrap gap-2">
                        <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <CheckCircle className="h-4 w-4 text-emerald-500" />
                          Configurações para o dia: {format(selectedGridDate, "eeee, dd/MM/yyyy", { locale: ptBR })}
                        </h4>

                        <div className="flex gap-2 text-[10px] text-muted-foreground">
                          {(() => {
                            const dateStr = format(selectedGridDate, "yyyy-MM-dd");
                            const { price, isCustom } = getPriceForDate(selectedRoom, dateStr);
                            const { blocked, reason } = getBlockForDate(selectedRoom, dateStr);
                            return (
                              <>
                                <span>Preço: <strong className="text-foreground">{fmtCurrency(price)}</strong> {isCustom ? "(Especial)" : "(Base)"}</span>
                                <span>•</span>
                                <span>Status: <strong className={blocked ? "text-rose-500" : "text-emerald-500"}>{blocked ? `Bloqueado (${reason})` : "Aberto"}</strong></span>
                              </>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
                        {/* Box 1: Definir Preço */}
                        <form onSubmit={handleDailyPriceSubmit} className="space-y-3">
                          <h5 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                            <DollarSign className="h-3.5 w-3.5 text-emerald-600" />
                            Alterar Tarifa
                          </h5>

                          <div className="space-y-1">
                            <Label className="text-[10px]" htmlFor="dp-price">Preço por Noite (R$)</Label>
                            <Input
                              id="dp-price"
                              type="number"
                              step="0.01"
                              min="0"
                              value={dailyPriceInput}
                              onChange={e => setDailyPriceInput(e.target.value)}
                              required
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label className="text-[10px]">De:</Label>
                              <Input
                                type="date"
                                value={format(selectedGridDate, "yyyy-MM-dd")}
                                disabled
                                className="h-8 text-xs bg-muted/40"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[10px]" htmlFor="dp-end">Até (Inclusive):</Label>
                              <Input
                                id="dp-end"
                                type="date"
                                min={format(selectedGridDate, "yyyy-MM-dd")}
                                value={dailyPriceEnd}
                                onChange={e => setDailyPriceEnd(e.target.value)}
                                required
                                className="h-8 text-xs"
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <Label className="text-[10px]" htmlFor="dp-label">Identificador (Opcional)</Label>
                            <Input
                              id="dp-label"
                              placeholder="Ex: Feriado, Fim de Semana"
                              value={dailyPriceLabel}
                              onChange={e => setDailyPriceLabel(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>

                          <Button type="submit" size="sm" disabled={savingDailyRate} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white h-8 text-xs">
                            {savingDailyRate ? "Salvando..." : "Aplicar Tarifa"}
                          </Button>
                        </form>

                        {/* Box 2: Bloqueio de Vendas */}
                        <form onSubmit={handleDailyBlockSubmit} className="space-y-3">
                          <h5 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                            <Lock className="h-3.5 w-3.5 text-rose-600" />
                            Bloquear Vendas
                          </h5>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label className="text-[10px]">De:</Label>
                              <Input
                                type="date"
                                value={format(selectedGridDate, "yyyy-MM-dd")}
                                disabled
                                className="h-8 text-xs bg-muted/40"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[10px]" htmlFor="db-end">Até (Inclusive):</Label>
                              <Input
                                id="db-end"
                                type="date"
                                min={format(selectedGridDate, "yyyy-MM-dd")}
                                value={dailyBlockEnd}
                                onChange={e => setDailyBlockEnd(e.target.value)}
                                required
                                className="h-8 text-xs"
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <Label className="text-[10px]" htmlFor="db-reason">Motivo do Bloqueio (Opcional)</Label>
                            <Input
                              id="db-reason"
                              placeholder="Ex: Manutenção, Feriado fechado"
                              value={dailyBlockReason}
                              onChange={e => setDailyBlockReason(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>

                          <Button type="submit" size="sm" variant="destructive" disabled={savingDailyBlock} className="w-full h-8 text-xs">
                            {savingDailyBlock ? "Salvando..." : "Confirmar Bloqueio"}
                          </Button>
                        </form>
                      </div>

                      {/* Regras Ativas list */}
                      <div className="pt-3 border-t grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        {/* Tarifas Especiais vigentes neste dia */}
                        <div className="space-y-1.5">
                          <p className="font-semibold text-muted-foreground text-[10px] uppercase tracking-wider">Tarifas especiais ativas:</p>
                          {(() => {
                            const activeRates = rates.filter(r => {
                              const isTarget = r.room_type_id === selectedRoom.id || r.room_type_id === null;
                              const dateStr = format(selectedGridDate, "yyyy-MM-dd");
                              const start = r.start_date.split("T")[0];
                              const end = r.end_date.split("T")[0];
                              return isTarget && dateStr >= start && dateStr <= end;
                            });

                            if (activeRates.length === 0) {
                              return <p className="text-muted-foreground italic text-[11px]">Nenhuma tarifa especial ativa.</p>;
                            }

                            return (
                              <div className="space-y-1 max-h-[100px] overflow-y-auto pr-1">
                                {activeRates.map(rate => (
                                  <div key={rate.id} className="flex items-center justify-between p-1.5 rounded bg-muted/65 border text-[11px]">
                                    <div>
                                      <strong className="text-emerald-600">{fmtCurrency(rate.price_per_night)}</strong>
                                      {rate.label && <span className="ml-1 text-[9px] text-muted-foreground bg-background px-1 py-0.5 rounded">{rate.label}</span>}
                                      <span className="block text-[9px] text-muted-foreground">Válido: {fmtDate(rate.start_date)} a {fmtDate(rate.end_date)} {rate.room_type_id === null && "(GLOBAL)"}</span>
                                    </div>
                                    <Button 
                                      variant="ghost" 
                                      size="icon" 
                                      type="button"
                                      className="h-5 w-5 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                                      onClick={() => handleDeleteDailyRateRule(rate.id)}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </div>

                        {/* Bloqueios vigentes neste dia */}
                        <div className="space-y-1.5">
                          <p className="font-semibold text-muted-foreground text-[10px] uppercase tracking-wider">Bloqueios ativos:</p>
                          {(() => {
                            const activeBlocks = blocks.filter(b => {
                              const isTarget = b.room_type_id === selectedRoom.id || b.room_type_id === null;
                              const dateStr = format(selectedGridDate, "yyyy-MM-dd");
                              const start = b.start_date.split("T")[0];
                              const end = b.end_date.split("T")[0];
                              return isTarget && dateStr >= start && dateStr <= end;
                            });

                            if (activeBlocks.length === 0) {
                              return <p className="text-muted-foreground italic text-[11px]">Nenhum bloqueio ativo.</p>;
                            }

                            return (
                              <div className="space-y-1 max-h-[100px] overflow-y-auto pr-1">
                                {activeBlocks.map(block => (
                                  <div key={block.id} className="flex items-center justify-between p-1.5 rounded bg-rose-50/50 border border-rose-100 text-rose-700 text-[11px] dark:bg-rose-950/10 dark:border-rose-900/30">
                                    <div>
                                      <strong>{block.reason || "Sem motivo"}</strong>
                                      <span className="block text-[9px] text-muted-foreground">Válido: {fmtDate(block.start_date)} a {fmtDate(block.end_date)} {block.room_type_id === null && "(GLOBAL)"}</span>
                                    </div>
                                    <Button 
                                      variant="ghost" 
                                      size="icon" 
                                      type="button"
                                      className="h-5 w-5 text-rose-600 hover:text-rose-800 hover:bg-rose-100"
                                      onClick={() => handleDeleteDailyBlockRule(block.id)}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                <div className="flex justify-end pt-1 border-t mt-4">
                  <Button variant="outline" type="button" onClick={() => setRoomModal(null)}>Fechar</Button>
                </div>
              </TabsContent>
            </Tabs>
          ) : (
            <form onSubmit={handleSaveRoom} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Número do Quarto</Label>
                  <Input value={roomForm.room_number} onChange={e => setRoomForm(p => ({ ...p, room_number: e.target.value }))} placeholder="Ex: 101, 201A..." />
                </div>
                <div className="space-y-1.5">
                  <Label>Nome / Tipo</Label>
                  <Input value={roomForm.name} onChange={e => setRoomForm(p => ({ ...p, name: e.target.value }))} placeholder="Ex: Suíte Luxo" required />
                </div>
                <div className="space-y-1.5">
                  <Label>Preço por Noite (R$)</Label>
                  <Input type="number" step="0.01" min="0" value={roomForm.price_per_night} onChange={e => setRoomForm(p => ({ ...p, price_per_night: e.target.value }))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>Tipo de Quarto (Café da Manhã)</Label>
                  <Select
                    value={roomForm.breakfast_mode === "included" ? "included" : "none"}
                    onValueChange={(val: "none" | "included") => setRoomForm(p => ({ ...p, breakfast_mode: val, free_breakfast_3nights: val === "included" ? p.free_breakfast_3nights : false }))}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="included">Com Café da Manhã Incluso</SelectItem>
                      <SelectItem value="none">Sem Café da Manhã</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {roomForm.breakfast_mode === "included" && (
                  <div className="space-y-1.5">
                    <Label className="text-emerald-700 dark:text-emerald-400 font-semibold">Valor do Café para Desconto 3+ Diárias (R$/diária)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Ex: 50.00 (automático: R$ 25 x hóspedes)"
                      value={roomForm.breakfast_price}
                      onChange={e => setRoomForm(p => ({ ...p, breakfast_price: e.target.value }))}
                    />
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label>Faixa Promocional no Card (Opcional)</Label>
                  <Input
                    value={roomForm.promo_badge_text}
                    onChange={e => setRoomForm(p => ({ ...p, promo_badge_text: e.target.value }))}
                    placeholder="Deixe em branco para exibir automático"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Ocupação Máxima</Label>
                  <Input type="number" min="1" max="20" value={roomForm.max_occupancy} onChange={e => setRoomForm(p => ({ ...p, max_occupancy: Number(e.target.value) }))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>Tipo de Cama</Label>
                  <Select value={roomForm.bed_type} onValueChange={handleBedTypeChange}>
                    <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>
                      {["Solteiro", "Casal", "Queen", "King", "Triplo", "Quádruplo", "Beliche", "Twin"].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Número de Camas</Label>
                  <Input type="number" min="1" max="10" value={roomForm.bed_count} onChange={e => setRoomForm(p => ({ ...p, bed_count: Number(e.target.value) }))} />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label>Unidades Físicas</Label>
                    <span className="text-[10px] text-muted-foreground">Qtd. em estoque</span>
                  </div>
                  <Input type="number" min="1" max="100" value={roomForm.total_units} onChange={e => setRoomForm(p => ({ ...p, total_units: parseInt(e.target.value) || 1 }))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>Área (m²)</Label>
                  <Input type="number" step="0.1" value={roomForm.size_sqm} onChange={e => setRoomForm(p => ({ ...p, size_sqm: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Tipo de Banheiro</Label>
                  <Input value={roomForm.bathroom_type} onChange={e => setRoomForm(p => ({ ...p, bathroom_type: e.target.value }))} placeholder="Ex: Privativo com banheira" />
                </div>
                <div className="col-span-2 space-y-1.5">
                  <Label>Descrição</Label>
                  <Textarea rows={3} value={roomForm.description} onChange={e => setRoomForm(p => ({ ...p, description: e.target.value }))} placeholder="Descreva as características..." />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Comodidades</Label>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {AMENITIES_OPTIONS.map(opt => (
                    <div key={opt} className="flex items-center space-x-2">
                      <Checkbox
                        id={`amenity-${opt}`}
                        checked={roomForm.amenities.includes(opt)}
                        onCheckedChange={(checked) => {
                          setRoomForm(p => ({
                            ...p,
                            amenities: checked ? [...p.amenities, opt] : p.amenities.filter(a => a !== opt)
                          }));
                        }}
                      />
                      <label htmlFor={`amenity-${opt}`} className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">{opt}</label>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Imagens do Quarto</Label>
                <ImageUpload
                  onFilesChange={setImageFiles}
                  existingImages={existingImages}
                  onDeleteExisting={handleDeleteImage}
                  maxFiles={5}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" type="button" onClick={() => setRoomModal(null)}>Cancelar</Button>
                <Button type="submit" disabled={saving}>
                  {saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                  Criar Quarto
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}