import { useEffect, useRef, useState } from 'react';
import { Download, Droplets, MapPinPlus, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { buildExportBundle, isValidExportBundle } from '@/lib/storage';
import type { DetourGuardConfig, FloodHotspot, FloodSensitivity, LatLngPoint, SavedPlace } from '@/types/commute';

interface FloodHotspotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialLocation: LatLngPoint | null;
  editingHotspot: FloodHotspot | null;
  onSave: (hotspot: FloodHotspot) => void;
  onDelete?: (id: string) => void;
}

export function FloodHotspotDialog({
  open,
  onOpenChange,
  initialLocation,
  editingHotspot,
  onSave,
  onDelete,
}: FloodHotspotDialogProps) {
  const [name, setName] = useState(editingHotspot?.name ?? '');
  const [radiusMeters, setRadiusMeters] = useState<number>(editingHotspot?.radiusMeters ?? 200);
  const [sensitivity, setSensitivity] = useState<FloodSensitivity>(
    editingHotspot?.sensitivity ?? 'rain_or_recent'
  );
  const [notes, setNotes] = useState(editingHotspot?.notes ?? '');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(editingHotspot?.name ?? '');
    setRadiusMeters(editingHotspot?.radiusMeters ?? 200);
    setSensitivity(editingHotspot?.sensitivity ?? 'rain_or_recent');
    setNotes(editingHotspot?.notes ?? '');
    setError('');
  }, [open, editingHotspot]);

  const targetLocation = editingHotspot?.location ?? initialLocation;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetLocation) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Masukkan nama lokasi minimal 2 karakter (misal: Simpang Pagarsih).');
      return;
    }

    onSave({
      id: editingHotspot?.id ?? `fh-${Date.now()}`,
      name: trimmed,
      location: targetLocation,
      radiusMeters,
      sensitivity,
      notes: notes.trim() || undefined,
      createdAt: editingHotspot?.createdAt ?? new Date().toISOString(),
    });
    setError('');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editingHotspot ? 'Edit Titik Rawan Banjir' : 'Tandai Titik Rawan Banjir'}</DialogTitle>
          <DialogDescription>
            {targetLocation
              ? `Koordinat: ${targetLocation.lat.toFixed(5)}, ${targetLocation.lng.toFixed(5)}`
              : 'Pilih titik langsung di peta Bandung.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="flood-name">
              Nama Lokasi / Ruas Jalan <span aria-hidden="true">*</span>
            </Label>
            <Input
              id="flood-name"
              name="floodName"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="Contoh: Pasteur BTC / Pagarsih / Cidurian"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'flood-name-err' : undefined}
              required
              autoFocus
            />
            {error && (
              <p id="flood-name-err" role="alert" className="text-xs text-red-600">
                {error}
              </p>
            )}
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-800">Radius Zona Genangan</legend>
            <div className="grid grid-cols-4 gap-2">
              {[100, 200, 350, 500].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRadiusMeters(r)}
                  className={`min-h-10 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    radiusMeters === r
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {r} m
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-800">Kapan Diperingatkan?</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-xs has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50">
                <input
                  type="radio"
                  name="sensitivity"
                  value="rain_or_recent"
                  checked={sensitivity === 'rain_or_recent'}
                  onChange={() => setSensitivity('rain_or_recent')}
                />
                <span>Saat hujan / pasca-hujan</span>
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-xs has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50">
                <input
                  type="radio"
                  name="sensitivity"
                  value="always"
                  checked={sensitivity === 'always'}
                  onChange={() => setSensitivity('always')}
                />
                <span>Selalu waspada</span>
              </label>
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="flood-notes">Catatan (Opsional)</Label>
            <Input
              id="flood-notes"
              name="floodNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Misal: Terendam selutut jika hujan > 30 menit"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2">
            {editingHotspot && onDelete ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  onDelete(editingHotspot.id);
                  onOpenChange(false);
                }}
              >
                <Trash2 className="h-4 w-4" />
                Hapus
              </Button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Batal
              </Button>
              <Button type="submit">Simpan Titik</Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface FloodManagerListProps {
  hotspots: FloodHotspot[];
  onStartPinOnMap: () => void;
  onEditHotspot: (hotspot: FloodHotspot) => void;
  onDeleteHotspot: (id: string) => void;
  onImportData: (payload: {
    home: SavedPlace | null;
    office: SavedPlace | null;
    hotspots: FloodHotspot[];
    detourGuard: DetourGuardConfig;
  }) => void;
}

export function FloodManagerList({
  hotspots,
  onStartPinOnMap,
  onEditHotspot,
  onDeleteHotspot,
  onImportData,
}: FloodManagerListProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExport = () => {
    const bundle = buildExportBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cek-rute-motor-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Backup JSON berhasil diunduh.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!isValidExportBundle(parsed)) {
        toast.error('Format file backup JSON tidak valid.');
        return;
      }
      onImportData({
        home: parsed.home ?? null,
        office: parsed.office ?? null,
        hotspots: parsed.hotspots,
        detourGuard: parsed.detourGuard,
      });
      toast.success(`Berhasil memuat ${parsed.hotspots.length} titik rawan banjir.`);
    } catch {
      toast.error('Gagal membaca file JSON.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" onClick={onStartPinOnMap} className="flex-1">
          <MapPinPlus className="h-4 w-4" />
          Pilih di Peta Bandung
        </Button>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={handleExport} title="Export JSON">
            <Download className="h-4 w-4" />
            Export
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            title="Import JSON"
          >
            <Upload className="h-4 w-4" />
            Import
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={handleImportFile}
          />
        </div>
      </div>

      {hotspots.length === 0 ? (
        <Card className="border-dashed bg-slate-50/70">
          <CardContent className="p-4 text-center text-xs text-slate-600">
            <Droplets className="mx-auto mb-2 h-6 w-6 text-slate-400" />
            <p className="font-medium text-slate-800">Belum ada titik rawan banjir pribadi</p>
            <p className="mt-1">
              Klik <strong>Pilih di Peta Bandung</strong> lalu tap ruas jalan yang sering tergenang saat hujan.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {hotspots.map((item) => (
            <Card key={item.id} className="transition-colors hover:border-slate-300">
              <CardContent className="flex items-start justify-between gap-2 p-3">
                <button
                  type="button"
                  onClick={() => onEditHotspot(item)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    <Droplets className="h-3.5 w-3.5 shrink-0 text-red-600" />
                    <span className="truncate text-sm font-medium text-slate-900">{item.name}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="text-[10px]">
                      Radius {item.radiusMeters} m
                    </Badge>
                    <Badge variant={item.sensitivity === 'always' ? 'destructive' : 'warning'} className="text-[10px]">
                      {item.sensitivity === 'always' ? 'Selalu Waspada' : 'Saat / Pasca Hujan'}
                    </Badge>
                  </div>
                  {item.notes && <p className="mt-1 truncate text-xs text-slate-500">{item.notes}</p>}
                </button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Hapus ${item.name}`}
                  onClick={() => onDeleteHotspot(item.id)}
                  className="h-8 w-8 shrink-0 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
