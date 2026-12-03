'use client'

import { useState, useEffect, useCallback } from 'react'
import { getSupabase } from '@/lib/supabase'
import { useAuth } from '@/components/AuthProvider'
import ActiviteitBijlagen from '@/components/ActiviteitBijlagen'
import Topbar from '@/components/Topbar'
import Toast from '@/components/Toast'
import GeenToegang from '@/components/GeenToegang'
import {
  Plus, X, ChevronLeft, ChevronRight, Scissors,
  Users, Download, BookOpen, Pencil, Trash2, MapPin, Upload, FileDown, Check, Settings
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

type ActType = 'knutsel' | 'kook_bak' | 'groepsspel'

interface WeekPlanning {
  id: string
  locatie_naam: string
  week_start: string
  groep_id: string | null
  thema: string | null
  aangemaakt_op: string
}

interface WeekGroep {
  id: string
  locatie_naam: string
  naam: string
  volgorde: number
}

interface WeekActiviteit {
  id: string
  planning_id: string
  type: ActType
  naam: string
  beschrijving: string | null
  materialen: string[]
  activiteit_id: string | null
  afbeelding_url: string | null
  dag: number | null
}

type Weergave = 'week' | 'dag'

interface BibliotheekActiviteit {
  id: string
  naam: string
  categorie: string
  beschrijving: string
  materialen: string[]
}

// ─── Config ───────────────────────────────────────────────────────────────────

const TYPE_CONFIG: Record<ActType, { label: string; icon: React.ReactNode; kleur: string; bg: string; beschrijving: string }> = {
  knutsel: {
    label: 'Knutsel',
    icon: <Scissors size={18} />,
    kleur: '#7C3AED',
    bg: '#EDE9FE',
    beschrijving: 'Creatieve knutselactiviteit',
  },
  kook_bak: {
    label: 'Koken / Bakken',
    icon: <span style={{ fontSize: 18 }}>🍳</span>,
    kleur: '#D97706',
    bg: '#FEF3C7',
    beschrijving: 'Kook- of bakactiviteit',
  },
  groepsspel: {
    label: 'Groepsspel',
    icon: <Users size={18} />,
    kleur: '#059669',
    bg: '#D1FAE5',
    beschrijving: 'Groepsactiviteit of spel',
  },
}

const ACTIVITEIT_SLOTS: ActType[] = ['knutsel', 'groepsspel']

const DAG_NAMEN = ['Maandag', 'Dinsdag', 'Woensdag', 'Donderdag', 'Vrijdag']

// ─── Helpers ──────────────────────────────────────────────────────────────────

function maandaagVanWeek(d: Date): Date {
  const dag = d.getDay()
  const ma = new Date(d)
  ma.setDate(d.getDate() - (dag === 0 ? 6 : dag - 1))
  ma.setHours(0, 0, 0, 0)
  return ma
}

function toDateStr(d: Date): string {
  const jaar = d.getFullYear()
  const maand = String(d.getMonth() + 1).padStart(2, '0')
  const dag = String(d.getDate()).padStart(2, '0')
  return `${jaar}-${maand}-${dag}`
}

function fmtWeek(weekStart: string): string {
  const ma = new Date(weekStart)
  const vr = new Date(ma); vr.setDate(ma.getDate() + 4)
  return `${ma.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })} – ${vr.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}`
}

function fmtMaand(weekStart: string): string {
  return new Date(weekStart).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
}

function dagDatum(weekStart: string, dagIndex: number): Date {
  const d = new Date(weekStart)
  d.setDate(d.getDate() + dagIndex)
  return d
}

function fmtDag(weekStart: string, dagIndex: number): string {
  return dagDatum(weekStart, dagIndex).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })
}

// ─── PDF Export ───────────────────────────────────────────────────────────────

type PdfDoc = import('jspdf').jsPDF

interface ExportItem {
  planning: WeekPlanning
  activiteiten: WeekActiviteit[]
  groepNaam: string | null
  weergave: Weergave
}

// Haalt een afbeelding op en zet 'm om naar een JPEG-dataURL die jsPDF aankan.
// Lukt een directe fetch niet (CORS bij externe hosts), dan via de eigen proxy.
async function haalAfbeelding(url: string): Promise<{ data: string; verhouding: number } | null> {
  async function laad(bron: string) {
    const res = await fetch(bron)
    if (!res.ok) throw new Error('ophalen mislukt')
    const blob = await res.blob()
    if (!blob.type.startsWith('image/')) throw new Error('geen afbeelding')

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const lezer = new FileReader()
      lezer.onload = () => resolve(lezer.result as string)
      lezer.onerror = () => reject(lezer.error)
      lezer.readAsDataURL(blob)
    })

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('laden mislukt'))
      el.src = dataUrl
    })

    // Naar JPEG omzetten (webp/png-transparantie kan jsPDF niet aan) en verkleinen
    const maxBreedte = 900
    const schaal = Math.min(1, maxBreedte / (img.naturalWidth || maxBreedte))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round((img.naturalWidth || maxBreedte) * schaal))
    canvas.height = Math.max(1, Math.round((img.naturalHeight || maxBreedte) * schaal))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('geen canvas')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

    return { data: canvas.toDataURL('image/jpeg', 0.72), verhouding: canvas.height / canvas.width }
  }

  try {
    return await laad(url)
  } catch {
    try {
      return await laad(`/api/afbeelding-proxy?url=${encodeURIComponent(url)}`)
    } catch {
      return null
    }
  }
}

// Tekent naam/foto/beschrijving/materialen van één activiteit, geeft de nieuwe y-positie terug
async function tekenActiviteitInhoud(
  doc: PdfDoc,
  act: WeekActiviteit,
  startY: number,
  marge: number,
  breedte: number,
  metFotos: boolean,
  nieuwePagina: () => void,
  zwart: [number, number, number],
): Promise<number> {
  let y = startY

  doc.setTextColor(...zwart)
  doc.setFontSize(14)
  doc.setFont('helvetica', 'bold')
  doc.text(act.naam, marge, y)
  y += 8

  if (metFotos && act.afbeelding_url) {
    const foto = await haalAfbeelding(act.afbeelding_url)
    if (foto) {
      const fotoBreedte = 80
      const fotoHoogte = Math.min(70, fotoBreedte * foto.verhouding)
      if (y + fotoHoogte > 272) nieuwePagina()
      try {
        doc.addImage(foto.data, 'JPEG', marge, y, fotoBreedte, fotoHoogte)
        y += fotoHoogte + 7
      } catch {
        // Afbeelding kon niet worden toegevoegd — sla 'm over
      }
    }
  }

  if (act.beschrijving) {
    doc.setFontSize(10)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(60, 60, 60)
    const regels: string[] = doc.splitTextToSize(act.beschrijving, breedte)
    if (y + regels.length * 5.5 > 272) nieuwePagina()
    doc.text(regels, marge, y)
    y += regels.length * 5.5 + 6
  }

  if (act.materialen.length > 0) {
    if (y > 262) nieuwePagina()
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(...zwart)
    doc.text('Benodigdheden:', marge, y)
    y += 6
    doc.setFont('helvetica', 'normal')
    act.materialen.forEach(m => {
      if (y > 270) nieuwePagina()
      doc.text(`• ${m}`, marge + 3, y)
      y += 5.5
    })
    y += 4
  }

  return y + 6
}

// Tekent één weekplanning op de huidige pagina van het document
async function tekenWeekplanning(doc: PdfDoc, item: ExportItem, metFotos: boolean) {
  const { planning, activiteiten, groepNaam } = item

  const groen: [number, number, number] = [140, 198, 63]
  const wit: [number, number, number] = [255, 255, 255]
  const zwart: [number, number, number] = [30, 30, 30]
  const grijs: [number, number, number] = [150, 150, 150]
  const marge = 15
  const breedte = 210 - marge * 2
  let y = 0

  function nieuwePagina() {
    doc.addPage()
    y = 20
  }

  // Header
  doc.setFillColor(...groen)
  doc.rect(0, 0, 210, 18, 'F')
  doc.setTextColor(...wit)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.text('De Theepot — Weekplanning', marge, 11)
  doc.setFont('helvetica', 'normal')
  doc.text(new Date().toLocaleDateString('nl-NL'), 210 - marge, 11, { align: 'right' })

  y = 30
  doc.setTextColor(...zwart)
  doc.setFontSize(20)
  doc.setFont('helvetica', 'bold')
  doc.text(`Weekplanning — ${planning.locatie_naam}`, marge, y)
  y += 8
  if (groepNaam) {
    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(61, 107, 26)
    doc.text(`Groep: ${groepNaam}`, marge, y)
    y += 7
  }
  doc.setFontSize(10)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(61, 107, 26)
  doc.text(`Week: ${fmtWeek(planning.week_start)}`, marge, y)
  if (planning.thema) {
    y += 6
    doc.text(`Thema: ${planning.thema}`, marge, y)
  }
  y += 14

  const typenVolgorde: ActType[] = ['knutsel', 'kook_bak', 'groepsspel']

  if (item.weergave === 'dag') {
    for (let dagIndex = 0; dagIndex < DAG_NAMEN.length; dagIndex++) {
      const dagActiviteiten = activiteiten.filter(a => a.dag === dagIndex)

      if (y > 250) nieuwePagina()
      doc.setFillColor(61, 107, 26)
      doc.rect(marge, y, breedte, 8, 'F')
      doc.setTextColor(...wit)
      doc.setFontSize(10)
      doc.setFont('helvetica', 'bold')
      doc.text(`${DAG_NAMEN[dagIndex]} ${fmtDag(planning.week_start, dagIndex)}`, marge + 4, y + 5.5)
      y += 13

      if (dagActiviteiten.length === 0) {
        doc.setTextColor(...grijs)
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(9)
        doc.text('Nog niet ingevuld', marge + 4, y)
        y += 12
        continue
      }

      for (const type of typenVolgorde) {
        const acts = dagActiviteiten.filter(a => a.type === type)
        if (acts.length === 0) continue
        const config = TYPE_CONFIG[type]
        if (y > 260) nieuwePagina()
        doc.setFontSize(9)
        doc.setFont('helvetica', 'bold')
        const kleurRGB = type === 'knutsel' ? [124, 58, 237] : type === 'kook_bak' ? [217, 119, 6] : [5, 150, 105]
        doc.setTextColor(...kleurRGB as [number, number, number])
        doc.text(config.label.toUpperCase(), marge, y)
        y += 5
        for (const act of acts) {
          y = await tekenActiviteitInhoud(doc, act, y, marge, breedte, metFotos, nieuwePagina, zwart)
        }
      }
    }
    return
  }

  // Per activiteit type (weekweergave)
  const typen = activiteiten.reduce((acc, a) => {
    if (!acc[a.type]) acc[a.type] = []
    acc[a.type].push(a)
    return acc
  }, {} as Record<string, WeekActiviteit[]>)

  for (const type of typenVolgorde) {
    const acts = typen[type] ?? []
    const config = TYPE_CONFIG[type]

    if (y > 240) nieuwePagina()

    // Type header
    const kleurRGB = type === 'knutsel' ? [124, 58, 237] : type === 'kook_bak' ? [217, 119, 6] : [5, 150, 105]
    const bgRGB = type === 'knutsel' ? [237, 233, 254] : type === 'kook_bak' ? [254, 243, 199] : [209, 250, 229]

    doc.setFillColor(...bgRGB as [number, number, number])
    doc.roundedRect(marge, y, breedte, 10, 2, 2, 'F')
    doc.setDrawColor(...kleurRGB as [number, number, number])
    doc.setLineWidth(0.5)
    doc.roundedRect(marge, y, breedte, 10, 2, 2, 'S')
    doc.setTextColor(...kleurRGB as [number, number, number])
    doc.setFontSize(11)
    doc.setFont('helvetica', 'bold')
    doc.text(config.label, marge + 4, y + 6.5)
    y += 14

    if (acts.length === 0) {
      doc.setTextColor(...grijs)
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(9)
      doc.text('Nog niet ingevuld', marge + 4, y)
      y += 14
      continue
    }

    for (const act of acts) {
      y = await tekenActiviteitInhoud(doc, act, y, marge, breedte, metFotos, nieuwePagina, zwart)
    }
  }
}

// Zet de voettekst met paginanummers op alle pagina's
function tekenVoetteksten(doc: PdfDoc, ondertitel: string) {
  const marge = 15
  const totaal = doc.getNumberOfPages()
  for (let p = 1; p <= totaal; p++) {
    doc.setPage(p)
    doc.setFillColor(245, 247, 245)
    doc.rect(0, 284, 210, 13, 'F')
    doc.setFontSize(7)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(150, 150, 150)
    doc.text(ondertitel, marge, 291)
    doc.text(`${p} / ${totaal}`, 210 - marge, 291, { align: 'right' })
  }
}

// Exporteert één of meerdere weekplanningen naar één PDF
async function exportPDF(
  items: ExportItem[],
  opties: { metFotos: boolean; bestandsnaam: string; ondertitel: string; opVoortgang?: (klaar: number, totaal: number) => void },
) {
  if (items.length === 0) return
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })

  for (let i = 0; i < items.length; i++) {
    if (i > 0) doc.addPage()
    await tekenWeekplanning(doc, items[i], opties.metFotos)
    opties.opVoortgang?.(i + 1, items.length)
  }

  tekenVoetteksten(doc, opties.ondertitel)
  doc.save(opties.bestandsnaam)
}

// Export van de week die nu op het scherm staat
async function exportHuidigeWeek(planning: WeekPlanning, activiteiten: WeekActiviteit[], groepNaam: string | null, weergave: Weergave, metFotos: boolean) {
  const naamDeel = groepNaam ? `_${groepNaam.replace(/[^a-zA-Z0-9]+/g, '-')}` : ''
  await exportPDF([{ planning, activiteiten, groepNaam, weergave }], {
    metFotos,
    bestandsnaam: `Weekplanning_${planning.locatie_naam}${naamDeel}_${planning.week_start}.pdf`,
    ondertitel: `De Theepot — Weekplanning ${planning.locatie_naam}${groepNaam ? ` · ${groepNaam}` : ''}`,
  })
}

// ─── Hoofd pagina ─────────────────────────────────────────────────────────────

export default function WeekplanningenPage() {
  const { profiel, isSuperadmin, rechten } = useAuth()
  const magZien = isSuperadmin || rechten.pagina_weekplanningen === 'lezen' || rechten.pagina_weekplanningen === 'bewerken'
  const magExporteren = isSuperadmin || rechten.weekplanning_exporteren === true
  const magGroepenBeheren = isSuperadmin || (rechten.pagina_weekplanningen === 'bewerken' && rechten.weekplanning_groepen_beheren === true)
  const magInstellingenBeheren = isSuperadmin || rechten.pagina_weekplanningen === 'bewerken'

  async function getToegankelijkeLocaties(alleLocaties: string[]): Promise<string[]> {
    const magAllesZien = isSuperadmin || profiel?.rol === 'directie' || profiel?.rol === 'leidinggevende'
    if (magAllesZien) return alleLocaties
    const { data } = await getSupabase()
      .from('locatie_toegang')
      .select('locatie_naam, toegang')
      .eq('profiel_id', profiel?.id ?? '')
      .eq('locatie_type', 'weekplanningen')
    const toegankelijk = (data ?? []).filter((t: { toegang: string }) => t.toegang !== 'geen').map((t: { locatie_naam: string }) => t.locatie_naam)
    return alleLocaties.filter(l => toegankelijk.includes(l))
  }

  const [locaties, setLocaties] = useState<string[]>([])
  const [actieveLocatie, setActieveLocatie] = useState<string>('')
  const [groepen, setGroepen] = useState<WeekGroep[]>([])
  const [actieveGroepId, setActieveGroepId] = useState<string | null>(null)
  const [groepenBeheer, setGroepenBeheer] = useState(false)
  const [huidigWeekStart, setHuidigWeekStart] = useState(toDateStr(maandaagVanWeek(new Date())))
  const [planning, setPlanning] = useState<WeekPlanning | null>(null)
  const [activiteiten, setActiviteiten] = useState<WeekActiviteit[]>([])
  const [thema, setThema] = useState('')
  const [themaBewerken, setThemaBewerken] = useState(false)
  const [laden, setLaden] = useState(false)
  const [actieveSlot, setActieveSlot] = useState<{ type: ActType; dag: number | null; bewerken: WeekActiviteit | null } | null>(null)
  const [detailActiviteit, setDetailActiviteit] = useState<WeekActiviteit | null>(null)
  const [toast, setToast] = useState<{ bericht: string; type: 'success' | 'error' } | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [weergave, setWeergave] = useState<Weergave>('week')
  const [instellingenOpen, setInstellingenOpen] = useState(false)

  // ── Locaties ophalen — wacht op profiel ────────────────────────────────────
  useEffect(() => {
    if (!profiel) return  // Wacht tot profiel geladen is
    async function laad() {
      const supabase = getSupabase()
      const { data } = await supabase.from('kasboek_locaties').select('naam').eq('actief', true).order('naam')
      const allen = (data ?? []).map((l: { naam: string }) => l.naam)
      const namen = await getToegankelijkeLocaties(allen)
      setLocaties(namen)
      if (namen.length > 0) setActieveLocatie(namen[0])
    }
    laad()
  }, [profiel?.id])  // Herlaad als profiel verandert

  // ── Groepen van de locatie ophalen ──────────────────────────────────────────
  const haalGroepenOp = useCallback(async () => {
    if (!actieveLocatie) { setGroepen([]); return }
    const { data } = await getSupabase()
      .from('week_groepen')
      .select('*')
      .eq('locatie_naam', actieveLocatie)
      .order('volgorde')
      .order('naam')
    setGroepen((data ?? []) as WeekGroep[])
  }, [actieveLocatie])

  useEffect(() => { haalGroepenOp() }, [haalGroepenOp])

  // ── Weergave-instelling (week/dag) van de locatie ophalen ───────────────────
  const haalWeergaveOp = useCallback(async () => {
    if (!actieveLocatie) { setWeergave('week'); return }
    const { data } = await getSupabase()
      .from('week_weergave_instellingen')
      .select('weergave')
      .eq('locatie_naam', actieveLocatie)
      .maybeSingle()
    setWeergave((data?.weergave as Weergave) ?? 'week')
  }, [actieveLocatie])

  useEffect(() => { haalWeergaveOp() }, [haalWeergaveOp])

  async function slaWeergaveOp(nieuweWeergave: Weergave) {
    setWeergave(nieuweWeergave)
    await getSupabase()
      .from('week_weergave_instellingen')
      .upsert({ locatie_naam: actieveLocatie, weergave: nieuweWeergave, aangepast_op: new Date().toISOString() })
    setToast({ bericht: `Weergave ingesteld op "${nieuweWeergave === 'week' ? 'Per week' : 'Per dag'}".`, type: 'success' })
  }

  // Bij locatiewissel terug naar de algemene planning
  useEffect(() => { setActieveGroepId(null) }, [actieveLocatie])

  // Zodra er groepen zijn, verdwijnt "Algemeen": kies dan altijd een echte groep
  useEffect(() => {
    if (groepen.length === 0) return
    if (!actieveGroepId || !groepen.some(g => g.id === actieveGroepId)) {
      setActieveGroepId(groepen[0].id)
    }
  }, [groepen, actieveGroepId])

  // ── Planning ophalen of aanmaken ────────────────────────────────────────────
  const haalPlanningOp = useCallback(async () => {
    if (!actieveLocatie) return
    setLaden(true)
    const supabase = getSupabase()

    const query = supabase
      .from('week_planningen')
      .select('*')
      .eq('locatie_naam', actieveLocatie)
      .eq('week_start', huidigWeekStart)
    const { data: bestaand } = await (actieveGroepId
      ? query.eq('groep_id', actieveGroepId)
      : query.is('groep_id', null)
    ).maybeSingle()

    if (bestaand) {
      setPlanning(bestaand as WeekPlanning)
      setThema(bestaand.thema ?? '')
      const { data: acts } = await supabase
        .from('week_activiteiten').select('*').eq('planning_id', bestaand.id)
      setActiviteiten((acts ?? []) as WeekActiviteit[])
    } else {
      setPlanning(null)
      setThema('')
      setActiviteiten([])
    }
    setLaden(false)
  }, [actieveLocatie, huidigWeekStart, actieveGroepId])

  useEffect(() => { haalPlanningOp() }, [haalPlanningOp])

  // ── Planning aanmaken ───────────────────────────────────────────────────────
  async function zorgVoorPlanning(): Promise<string | null> {
    if (planning) return planning.id
    const { data, error } = await getSupabase().from('week_planningen').insert({
      locatie_naam: actieveLocatie,
      week_start: huidigWeekStart,
      groep_id: actieveGroepId,
      thema: thema || null,
      aangemaakt_door: profiel?.id,
    }).select().single()
    if (error || !data) return null
    setPlanning(data as WeekPlanning)
    return data.id
  }

  // ── Thema opslaan ───────────────────────────────────────────────────────────
  async function slaThemaOp() {
    const supabase = getSupabase()
    if (planning) {
      await supabase.from('week_planningen').update({ thema: thema || null }).eq('id', planning.id)
    } else {
      await zorgVoorPlanning()
    }
    setThemaBewerken(false)
    setToast({ bericht: 'Thema opgeslagen!', type: 'success' })
    await haalPlanningOp()
  }

  // ── Activiteit opslaan ──────────────────────────────────────────────────────
  async function slaActiviteitOp(type: ActType, naam: string, beschrijving: string, materialen: string[], activiteitId: string | null, afbeeldingUrl: string | null, dag: number | null, bewerkenId: string | null) {
    const planningId = await zorgVoorPlanning()
    if (!planningId) return

    const supabase = getSupabase()

    if (bewerkenId) {
      await supabase.from('week_activiteiten').update({ naam, beschrijving: beschrijving || null, materialen, activiteit_id: activiteitId, afbeelding_url: afbeeldingUrl }).eq('id', bewerkenId)
    } else {
      await supabase.from('week_activiteiten').insert({ planning_id: planningId, type, naam, beschrijving: beschrijving || null, materialen, activiteit_id: activiteitId, afbeelding_url: afbeeldingUrl, dag })
    }

    setActieveSlot(null)
    setToast({ bericht: `${TYPE_CONFIG[type].label} opgeslagen!`, type: 'success' })
    await haalPlanningOp()
  }

  // ── Activiteit verwijderen ──────────────────────────────────────────────────
  async function verwijderActiviteit(id: string) {
    await getSupabase().from('week_activiteiten').delete().eq('id', id)
    setToast({ bericht: 'Verwijderd.', type: 'success' })
    await haalPlanningOp()
  }

  // ── Groepen beheren ─────────────────────────────────────────────────────────
  async function voegGroepToe(naam: string) {
    const schoon = naam.trim()
    if (!schoon || !actieveLocatie) return
    const { data, error } = await getSupabase().from('week_groepen').insert({
      locatie_naam: actieveLocatie,
      naam: schoon,
      volgorde: groepen.length,
      aangemaakt_door: profiel?.id,
    }).select().single()
    if (error || !data) {
      setToast({ bericht: 'Groep aanmaken mislukt — bestaat deze naam al?', type: 'error' })
      return
    }
    await haalGroepenOp()
    setActieveGroepId(data.id)
    setToast({ bericht: `Groep "${schoon}" toegevoegd!`, type: 'success' })
  }

  async function hernoemGroep(id: string, naam: string) {
    const schoon = naam.trim()
    if (!schoon) return
    const { error } = await getSupabase().from('week_groepen').update({ naam: schoon }).eq('id', id)
    if (error) {
      setToast({ bericht: 'Hernoemen mislukt — bestaat deze naam al?', type: 'error' })
      return
    }
    await haalGroepenOp()
    setToast({ bericht: 'Groepsnaam opgeslagen!', type: 'success' })
  }

  async function verwijderGroep(groep: WeekGroep) {
    if (!confirm(`Groep "${groep.naam}" verwijderen? Alle weekplanningen van deze groep gaan verloren.`)) return
    await getSupabase().from('week_groepen').delete().eq('id', groep.id)
    if (actieveGroepId === groep.id) setActieveGroepId(null)
    await haalGroepenOp()
    setToast({ bericht: `Groep "${groep.naam}" verwijderd.`, type: 'success' })
  }

  const actieveGroep = groepen.find(g => g.id === actieveGroepId) ?? null
  const isHuidigeWeek = huidigWeekStart === toDateStr(maandaagVanWeek(new Date()))

  // ── SLOTS: knutsel kan worden vervangen door kook_bak ──────────────────────
  // Bepaalt de actieve slots (knutsel OF kook_bak, plus groepsspel) voor een dag
  // (of voor de hele week als dag = null, de oude weekweergave). Elk slot kan
  // meerdere activiteiten bevatten.
  function bepaalSlots(dag: number | null) {
    const vanDag = activiteiten.filter(a => a.dag === dag)
    const knutselLijst = vanDag.filter(a => a.type === 'knutsel')
    const kookLijst = vanDag.filter(a => a.type === 'kook_bak')
    const groepLijst = vanDag.filter(a => a.type === 'groepsspel')
    const slot1Type: ActType = knutselLijst.length === 0 && kookLijst.length > 0 ? 'kook_bak' : 'knutsel'
    const slot1Lijst = slot1Type === 'kook_bak' ? kookLijst : knutselLijst
    return { slot1Type, slot1Lijst, groepLijst }
  }

  const { slot1Type, slot1Lijst, groepLijst } = bepaalSlots(null)

  // ─── RENDER ─────────────────────────────────────────────────────────────────

  if (!magZien) return <GeenToegang titel="Weekplanningen" beschrijving="Je hebt geen toegang tot de weekplanningen." />

  return (
    <>
      <Topbar
        titel="Weekplanningen"
        subtitel={actieveLocatie ? `${actieveLocatie}${actieveGroep ? ` · ${actieveGroep.naam}` : ''}` : 'Selecteer een locatie'}
        acties={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {planning && magExporteren && (
              <button className="btn" onClick={() => exportHuidigeWeek(planning, activiteiten, actieveGroep?.naam ?? null, weergave, true)}>
                <Download size={14} /> PDF
              </button>
            )}
            {magExporteren && locaties.length > 0 && (
              <button className="btn" onClick={() => setExportOpen(true)}>
                <FileDown size={14} /> Exporteren
              </button>
            )}
            {magInstellingenBeheren && locaties.length > 0 && (
              <button className="btn" onClick={() => setInstellingenOpen(true)}>
                <Settings size={14} /> Instellingen
              </button>
            )}
          </div>
        }
      />

      <div className="page-content">

        {/* Locatie tabs */}
        {locaties.length > 0 && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            <MapPin size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            {locaties.map(loc => (
              <button
                key={loc}
                onClick={() => setActieveLocatie(loc)}
                style={{ padding: '7px 16px', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', border: '1.5px solid', transition: 'all 0.12s', borderColor: actieveLocatie === loc ? 'var(--primary)' : 'var(--border-dark)', background: actieveLocatie === loc ? 'var(--primary)' : 'var(--bg-card)', color: actieveLocatie === loc ? '#fff' : 'var(--text)' }}
              >
                {loc}
              </button>
            ))}
          </div>
        )}

        {/* Groep tabs */}
        {locaties.length > 0 && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            <Users size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            {(groepen.length === 0 ? [{ id: null as string | null, naam: 'Algemeen' }] : groepen).map(g => (
              <button
                key={g.id ?? 'algemeen'}
                onClick={() => setActieveGroepId(g.id)}
                style={{ padding: '5px 14px', borderRadius: 20, fontSize: 12, fontWeight: 500, cursor: 'pointer', border: '1.5px solid', transition: 'all 0.12s', borderColor: actieveGroepId === g.id ? 'var(--primary)' : 'var(--border-dark)', background: actieveGroepId === g.id ? 'var(--primary-xlight)' : 'var(--bg-card)', color: actieveGroepId === g.id ? 'var(--primary-text)' : 'var(--text)' }}
              >
                {g.naam}
              </button>
            ))}
            {magGroepenBeheren && (
              <button className="btn btn-sm" style={{ fontSize: 11, padding: '4px 10px' }} onClick={() => setGroepenBeheer(true)}>
                <Plus size={12} /> Groepen beheren
              </button>
            )}
          </div>
        )}

        {locaties.length === 0 && (
          <div className="empty-state">
            <MapPin size={36} />
            <h3>Geen locaties</h3>
            <p>Voeg eerst locaties toe via het Kasboek.</p>
          </div>
        )}

        {locaties.length > 0 && (
          <>
            {/* Week navigatie */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
              <button className="btn" style={{ padding: '6px 8px' }} onClick={() => { const d = new Date(huidigWeekStart); d.setDate(d.getDate() - 7); setHuidigWeekStart(toDateStr(d)) }}><ChevronLeft size={16} /></button>
              <button
                onClick={() => setHuidigWeekStart(toDateStr(maandaagVanWeek(new Date())))}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '5px 18px', borderRadius: 8, border: `1.5px solid ${isHuidigeWeek ? 'var(--primary)' : 'var(--border-dark)'}`, background: isHuidigeWeek ? 'var(--primary-xlight)' : 'var(--bg-card)', cursor: 'pointer', minWidth: 220 }}
              >
                <span style={{ fontFamily: 'Sora, sans-serif', fontSize: 13, fontWeight: 700, color: isHuidigeWeek ? 'var(--primary-text)' : 'var(--text)' }}>
                  {fmtWeek(huidigWeekStart)}
                </span>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{fmtMaand(huidigWeekStart)}</span>
              </button>
              <button className="btn" style={{ padding: '6px 8px' }} onClick={() => { const d = new Date(huidigWeekStart); d.setDate(d.getDate() + 7); setHuidigWeekStart(toDateStr(d)) }}><ChevronRight size={16} /></button>
            </div>

            {/* Thema */}
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-body" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 20 }}>🎨</span>
                {themaBewerken ? (
                  <>
                    <input
                      className="form-input"
                      style={{ flex: 1 }}
                      value={thema}
                      onChange={e => setThema(e.target.value)}
                      placeholder="Weekthema (optioneel) — bijv. Jungle, Ruimtevaart..."
                      autoFocus
                      onKeyDown={e => e.key === 'Enter' && slaThemaOp()}
                    />
                    <button className="btn btn-primary btn-sm" onClick={slaThemaOp}>Opslaan</button>
                    <button className="btn btn-sm" onClick={() => setThemaBewerken(false)}>Annuleren</button>
                  </>
                ) : (
                  <>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>Weekthema</div>
                      <div style={{ fontSize: 14, fontWeight: thema ? 600 : 400, color: thema ? 'var(--text)' : 'var(--text-muted)', fontStyle: thema ? 'normal' : 'italic' }}>
                        {thema || 'Geen thema ingesteld'}
                      </div>
                    </div>
                    <button className="btn btn-sm" onClick={() => setThemaBewerken(true)}>
                      <Pencil size={13} /> {thema ? 'Wijzigen' : 'Instellen'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Activiteiten slots */}
            {laden ? (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Laden...</div>
            ) : weergave === 'week' ? (
              <div className="grid-2col">

                {/* Slot 1: Knutsel / Koken */}
                <ActiviteitCategorie
                  type={slot1Type}
                  activiteiten={slot1Lijst}
                  alternatiefType={slot1Type === 'knutsel' ? 'kook_bak' : 'knutsel'}
                  onWijzigType={(nieuwType) => setActieveSlot({ type: nieuwType, dag: null, bewerken: null })}
                  onBekijk={act => setDetailActiviteit(act)}
                  onBewerk={act => setActieveSlot({ type: act.type, dag: null, bewerken: act })}
                  onVerwijder={act => verwijderActiviteit(act.id)}
                  onToevoegen={() => setActieveSlot({ type: slot1Type, dag: null, bewerken: null })}
                />

                {/* Slot 2: Groepsspel */}
                <ActiviteitCategorie
                  type="groepsspel"
                  activiteiten={groepLijst}
                  onBekijk={act => setDetailActiviteit(act)}
                  onBewerk={act => setActieveSlot({ type: 'groepsspel', dag: null, bewerken: act })}
                  onVerwijder={act => verwijderActiviteit(act.id)}
                  onToevoegen={() => setActieveSlot({ type: 'groepsspel', dag: null, bewerken: null })}
                />
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(220px, 1fr))', gap: 14, overflowX: 'auto' }}>
                {DAG_NAMEN.map((dagNaam, dagIndex) => {
                  const dagSlots = bepaalSlots(dagIndex)
                  return (
                    <div key={dagIndex} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ textAlign: 'center', padding: '6px 0' }}>
                        <div style={{ fontFamily: 'Sora, sans-serif', fontSize: 13, fontWeight: 700 }}>{dagNaam}</div>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{fmtDag(huidigWeekStart, dagIndex)}</div>
                      </div>

                      <ActiviteitCategorie
                        type={dagSlots.slot1Type}
                        activiteiten={dagSlots.slot1Lijst}
                        compact
                        alternatiefType={dagSlots.slot1Type === 'knutsel' ? 'kook_bak' : 'knutsel'}
                        onWijzigType={(nieuwType) => setActieveSlot({ type: nieuwType, dag: dagIndex, bewerken: null })}
                        onBekijk={act => setDetailActiviteit(act)}
                        onBewerk={act => setActieveSlot({ type: act.type, dag: dagIndex, bewerken: act })}
                        onVerwijder={act => verwijderActiviteit(act.id)}
                        onToevoegen={() => setActieveSlot({ type: dagSlots.slot1Type, dag: dagIndex, bewerken: null })}
                      />

                      <ActiviteitCategorie
                        type="groepsspel"
                        activiteiten={dagSlots.groepLijst}
                        compact
                        onBekijk={act => setDetailActiviteit(act)}
                        onBewerk={act => setActieveSlot({ type: 'groepsspel', dag: dagIndex, bewerken: act })}
                        onVerwijder={act => verwijderActiviteit(act.id)}
                        onToevoegen={() => setActieveSlot({ type: 'groepsspel', dag: dagIndex, bewerken: null })}
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal voor activiteit toevoegen/bewerken */}
      {actieveSlot && (
        <ActiviteitModal
          type={actieveSlot.type}
          dag={actieveSlot.dag}
          bestaand={actieveSlot.bewerken}
          onSave={slaActiviteitOp}
          onClose={() => setActieveSlot(null)}
        />
      )}

      {/* Detail modal */}
      {detailActiviteit && (
        <DetailModal
          activiteit={detailActiviteit}
          type={detailActiviteit.type as ActType}
          onClose={() => setDetailActiviteit(null)}
        />
      )}

      {/* Groepen beheren */}
      {groepenBeheer && (
        <GroepenModal
          locatie={actieveLocatie}
          groepen={groepen}
          onToevoegen={voegGroepToe}
          onHernoemen={hernoemGroep}
          onVerwijderen={verwijderGroep}
          onClose={() => setGroepenBeheer(false)}
        />
      )}

      {/* Meerdere weken exporteren */}
      {exportOpen && (
        <ExportModal
          locatie={actieveLocatie}
          groepen={groepen}
          actieveGroepId={actieveGroepId}
          startWeek={huidigWeekStart}
          weergave={weergave}
          onKlaar={bericht => setToast({ bericht, type: 'success' })}
          onFout={bericht => setToast({ bericht, type: 'error' })}
          onClose={() => setExportOpen(false)}
        />
      )}

      {/* Instellingen */}
      {instellingenOpen && (
        <InstellingenModal
          locatie={actieveLocatie}
          weergave={weergave}
          onWijzig={slaWeergaveOp}
          onClose={() => setInstellingenOpen(false)}
        />
      )}

      {toast && <Toast bericht={toast.bericht} type={toast.type} onClose={() => setToast(null)} />}
    </>
  )
}

// ─── Activiteit Slot Card ─────────────────────────────────────────────────────

function ActiviteitCategorie({ type, activiteiten, alternatiefType, onWijzigType, onBekijk, onBewerk, onVerwijder, onToevoegen, compact }: {
  type: ActType
  activiteiten: WeekActiviteit[]
  alternatiefType?: ActType
  onWijzigType?: (nieuwType: ActType) => void
  onBekijk: (activiteit: WeekActiviteit) => void
  onBewerk: (activiteit: WeekActiviteit) => void
  onVerwijder: (activiteit: WeekActiviteit) => void
  onToevoegen: () => void
  compact?: boolean
}) {
  const config = TYPE_CONFIG[type]
  const altConfig = alternatiefType ? TYPE_CONFIG[alternatiefType] : null
  const leeg = activiteiten.length === 0

  return (
    <div className="card" style={{ overflow: 'hidden' }}>
      {/* Gekleurde bovenbalk */}
      <div style={{ height: 5, background: config.kleur }} />

      <div className="card-header" style={compact ? { padding: '8px 10px' } : undefined}>
        <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 6 : 8 }}>
          <div style={{ width: compact ? 24 : 32, height: compact ? 24 : 32, borderRadius: 7, background: config.bg, color: config.kleur, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {compact ? (type === 'groepsspel' ? <Users size={13} /> : type === 'kook_bak' ? <span style={{ fontSize: 13 }}>🍳</span> : <Scissors size={13} />) : config.icon}
          </div>
          <div>
            <div className="card-title" style={compact ? { fontSize: 12 } : undefined}>{config.label}{activiteiten.length > 0 ? ` (${activiteiten.length})` : ''}</div>
            {!compact && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{config.beschrijving}</div>}
          </div>
        </div>

        {/* Wissel knop — alleen zolang deze categorie nog leeg is */}
        {leeg && altConfig && onWijzigType && (
          <button
            className="btn btn-sm"
            style={{ fontSize: compact ? 10 : 11, padding: compact ? '2px 6px' : '3px 10px' }}
            onClick={() => onWijzigType(alternatiefType!)}
            title={`Wissel naar ${altConfig.label}`}
          >
            ⇄{!compact && ` ${altConfig.label}`}
          </button>
        )}
      </div>

      <div className="card-body" style={compact ? { padding: 10 } : undefined}>
        {leeg ? (
          /* Leeg slot */
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: compact ? '10px 0' : '24px 0', gap: compact ? 6 : 10 }}>
            {!compact && <div style={{ fontSize: 32, opacity: 0.3 }}>{type === 'groepsspel' ? '🎮' : type === 'kook_bak' ? '🍳' : '✂️'}</div>}
            {!compact && (
              <p style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', margin: 0 }}>
                Nog geen {config.label.toLowerCase()} gepland
              </p>
            )}
            <button className="btn btn-primary btn-sm" style={compact ? { fontSize: 11, padding: '4px 8px' } : undefined} onClick={onToevoegen}>
              <Plus size={compact ? 11 : 13} /> {compact ? 'Toevoegen' : `${config.label} toevoegen`}
            </button>
          </div>
        ) : (
          /* Gevulde lijst */
          <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 8 : 12 }}>
            {activiteiten.map((activiteit, i) => (
              <div key={activiteit.id} style={i < activiteiten.length - 1 ? { paddingBottom: compact ? 8 : 12, borderBottom: '1px solid var(--border)' } : undefined}>
                {!compact && activiteit.afbeelding_url && (
                  <div style={{ margin: '0 0 8px', borderRadius: 8, overflow: 'hidden' }}>
                    <img src={activiteit.afbeelding_url} alt={activiteit.naam} style={{ width: '100%', height: 'auto', display: 'block' }} onError={e => { (e.target as HTMLImageElement).parentElement!.style.display = 'none' }} />
                  </div>
                )}
                <div style={{ fontFamily: 'Sora, sans-serif', fontSize: compact ? 13 : 15, fontWeight: 700, marginBottom: compact ? 4 : 6 }}>
                  {activiteit.naam}
                </div>
                {!compact && activiteit.beschrijving && (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: 10, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {activiteit.beschrijving}
                  </p>
                )}
                {!compact && activiteit.materialen.length > 0 && (
                  <div style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Benodigdheden</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {activiteit.materialen.map((m, j) => (
                        <span key={j} style={{ padding: '2px 9px', borderRadius: 20, background: config.bg, color: config.kleur, fontSize: 11, fontWeight: 500 }}>{m}</span>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ display: 'flex', gap: compact ? 4 : 8, flexWrap: 'wrap' }}>
                  <button className="btn btn-sm" style={compact ? { fontSize: 10, padding: '2px 6px' } : undefined} onClick={() => onBekijk(activiteit)}>👁{!compact && ' Bekijken'}</button>
                  <button className="btn btn-sm" style={compact ? { fontSize: 10, padding: '2px 6px' } : undefined} onClick={() => onBewerk(activiteit)}><Pencil size={compact ? 10 : 12} />{!compact && ' Bewerken'}</button>
                  <button className="btn btn-sm" style={{ color: '#DC2626', borderColor: '#FECACA', marginLeft: 'auto', ...(compact ? { fontSize: 10, padding: '2px 6px' } : {}) }} onClick={() => onVerwijder(activiteit)}><Trash2 size={compact ? 10 : 12} />{!compact && ' Verwijderen'}</button>
                </div>
              </div>
            ))}
            <button className="btn btn-sm" style={compact ? { fontSize: 10, padding: '4px 8px' } : undefined} onClick={onToevoegen}>
              <Plus size={compact ? 10 : 12} /> Nog een {config.label.toLowerCase()} toevoegen
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Activiteit Modal ─────────────────────────────────────────────────────────

function ActiviteitModal({ type, dag, bestaand, onSave, onClose }: {
  type: ActType
  dag: number | null
  bestaand: WeekActiviteit | null
  onSave: (type: ActType, naam: string, beschrijving: string, materialen: string[], activiteitId: string | null, afbeeldingUrl: string | null, dag: number | null, bewerkenId: string | null) => void
  onClose: () => void
}) {
  const config = TYPE_CONFIG[type]
  const [tab, setTab] = useState<'handmatig' | 'bibliotheek'>('handmatig')
  const [naam, setNaam] = useState(bestaand?.naam ?? '')
  const [beschrijving, setBeschrijving] = useState(bestaand?.beschrijving ?? '')
  const [materialenRaw, setMaterialenRaw] = useState((bestaand?.materialen ?? []).join(', '))
  const [activiteitId, setActiviteitId] = useState<string | null>(bestaand?.activiteit_id ?? null)
  const [bibliotheek, setBibliotheek] = useState<BibliotheekActiviteit[]>([])
  const [zoek, setZoek] = useState('')
  const [laden, setLaden] = useState(false)
  const [afbeeldingBestand, setAfbeeldingBestand] = useState<File | null>(null)
  const [afbeeldingPreview, setAfbeeldingPreview] = useState<string | null>(bestaand?.afbeelding_url ?? null)
  const [afbeeldingUrl, setAfbeeldingUrl] = useState<string | null>(bestaand?.afbeelding_url ?? null)
  const [urlInvoer, setUrlInvoer] = useState(bestaand?.afbeelding_url ?? '')
  const [uploading, setUploading] = useState(false)

  async function kiesAfbeelding(bestand: File) {
    setAfbeeldingBestand(bestand)
    const reader = new FileReader()
    reader.onload = e => setAfbeeldingPreview(e.target?.result as string)
    reader.readAsDataURL(bestand)

    // Upload naar Supabase storage
    setUploading(true)
    const ext = bestand.name.split('.').pop()?.toLowerCase() || 'jpg'
    const pad = `week-activiteit-${Date.now()}.${ext}`
    const supabase = getSupabase()
    const { error } = await supabase.storage.from('activiteit-afbeeldingen').upload(pad, bestand, { upsert: true })
    if (!error) {
      const { data } = supabase.storage.from('activiteit-afbeeldingen').getPublicUrl(pad)
      setAfbeeldingUrl(data.publicUrl)
      setUrlInvoer(data.publicUrl)
    }
    setUploading(false)
  }

  function verwerkUrlInvoer(url: string) {
    setUrlInvoer(url)
    if (url.trim()) {
      setAfbeeldingUrl(url.trim())
      setAfbeeldingPreview(url.trim())
      setAfbeeldingBestand(null)
    } else {
      setAfbeeldingUrl(null)
      setAfbeeldingPreview(null)
    }
  }

  useEffect(() => {
    getSupabase().from('activiteiten').select('id, naam, categorie, beschrijving, materialen').order('naam')
      .then(({ data }) => setBibliotheek((data ?? []) as BibliotheekActiviteit[]))
  }, [])

  const gefilterd = bibliotheek.filter(a =>
    !zoek || a.naam.toLowerCase().includes(zoek.toLowerCase()) || a.categorie.toLowerCase().includes(zoek.toLowerCase())
  )

  function kiesUitBibliotheek(a: BibliotheekActiviteit) {
    setNaam(a.naam)
    setBeschrijving(a.beschrijving ?? '')
    setMaterialenRaw(a.materialen?.join(', ') ?? '')
    setActiviteitId(a.id)
    setTab('handmatig')
  }

  function handleSave() {
    if (!naam.trim()) return
    const materialen = materialenRaw.split(',').map(s => s.trim()).filter(Boolean)
    onSave(type, naam.trim(), beschrijving.trim(), materialen, activiteitId, afbeeldingUrl, dag, bestaand?.id ?? null)
  }

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 30, height: 30, borderRadius: 7, background: config.bg, color: config.kleur, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {config.icon}
            </div>
            <span className="card-title">{bestaand ? 'Bewerken' : 'Toevoegen'} — {config.label}{dag !== null ? ` (${DAG_NAMEN[dag]})` : ''}</span>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
          {(['handmatig', 'bibliotheek'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontSize: 13, fontWeight: tab === t ? 600 : 400, color: tab === t ? 'var(--primary)' : 'var(--text-muted)', borderBottom: tab === t ? '2px solid var(--primary)' : '2px solid transparent' }}>
              {t === 'handmatig' ? '✏️ Handmatig' : '📚 Uit bibliotheek'}
            </button>
          ))}
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {tab === 'handmatig' ? (
            <>
              <div>
                <label className="form-label">Naam activiteit *</label>
                <input className="form-input" value={naam} onChange={e => setNaam(e.target.value)} placeholder={`Naam van de ${config.label.toLowerCase()}`} autoFocus />
              </div>
              <div>
                <label className="form-label">Beschrijving</label>
                <textarea className="form-textarea" value={beschrijving} onChange={e => setBeschrijving(e.target.value)} placeholder="Korte omschrijving..." style={{ minHeight: 80 }} />
              </div>
              <div>
                <label className="form-label">Benodigdheden (kommagescheiden)</label>
                <input className="form-input" value={materialenRaw} onChange={e => setMaterialenRaw(e.target.value)} placeholder="Schaar, lijm, papier..." />
                {materialenRaw && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                    {materialenRaw.split(',').map(s => s.trim()).filter(Boolean).map((m, i) => (
                      <span key={i} style={{ padding: '2px 9px', borderRadius: 20, background: config.bg, color: config.kleur, fontSize: 11, fontWeight: 500 }}>{m}</span>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="form-label">Voorbeeldafbeelding (optioneel)</label>
                {afbeeldingPreview ? (
                  <div style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)', marginBottom: 8 }}>
                    <img src={afbeeldingPreview} alt="Preview" style={{ width: '100%', maxHeight: 160, objectFit: 'cover', display: 'block' }} onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                    <button onClick={() => { setAfbeeldingPreview(null); setAfbeeldingBestand(null); setAfbeeldingUrl(null); setUrlInvoer('') }} style={{ position: 'absolute', top: 6, right: 6, background: 'rgba(220,38,38,0.8)', border: 'none', color: '#fff', borderRadius: 6, padding: '3px 8px', cursor: 'pointer', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <X size={11} /> Verwijderen
                    </button>
                  </div>
                ) : (
                  <label style={{ cursor: 'pointer', display: 'block', marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderRadius: 9, border: '2px dashed var(--border-dark)', background: 'var(--bg)' }}
                      onMouseEnter={e => (e.currentTarget.style.borderColor = config.kleur)}
                      onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border-dark)')}
                    >
                      <Upload size={16} color="var(--text-muted)" style={{ opacity: 0.6, flexShrink: 0 }} />
                      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{uploading ? 'Uploaden...' : 'Klik om een foto te uploaden'}</span>
                    </div>
                    <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => e.target.files?.[0] && kiesAfbeelding(e.target.files[0])} />
                  </label>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>Of plak URL:</span>
                  <input
                    className="form-input"
                    style={{ fontSize: 12 }}
                    value={urlInvoer}
                    onChange={e => verwerkUrlInvoer(e.target.value)}
                    placeholder="https://..."
                  />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn" onClick={onClose}>Annuleren</button>
                <button className="btn btn-primary" onClick={handleSave} disabled={!naam.trim()}>
                  {bestaand ? 'Opslaan' : 'Toevoegen'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="search-bar" style={{ maxWidth: '100%' }}>
                <BookOpen size={14} color="var(--text-muted)" />
                <input placeholder="Zoek op naam of categorie..." value={zoek} onChange={e => setZoek(e.target.value)} style={{ flex: 1 }} />
              </div>
              <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
                {gefilterd.length === 0 && (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', padding: 20 }}>
                    {bibliotheek.length === 0 ? 'Bibliotheek is leeg.' : 'Geen resultaten.'}
                  </p>
                )}
                {gefilterd.map(a => (
                  <div
                    key={a.id}
                    onClick={() => kiesUitBibliotheek(a)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', cursor: 'pointer', background: 'var(--bg)', transition: 'border-color 0.12s' }}
                    onMouseEnter={e => (e.currentTarget.style.borderColor = config.kleur)}
                    onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 500, fontSize: 13 }}>{a.naam}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{a.categorie}</div>
                    </div>
                    <span style={{ fontSize: 11, color: config.kleur, fontWeight: 500 }}>Kiezen →</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Detail Modal ─────────────────────────────────────────────────────────────

function DetailModal({ activiteit, type, onClose }: {
  activiteit: WeekActiviteit
  type: ActType
  onClose: () => void
}) {
  const config = TYPE_CONFIG[type]

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
        {/* Gekleurde top */}
        <div style={{ height: 5, background: config.kleur, borderRadius: '14px 14px 0 0' }} />

        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: config.bg, color: config.kleur, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {config.icon}
            </div>
            <div>
              <div style={{ fontSize: 10, fontWeight: 600, color: config.kleur, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{config.label}</div>
              <div style={{ fontFamily: 'Sora, sans-serif', fontSize: 17, fontWeight: 700, color: 'var(--text)' }}>{activiteit.naam}</div>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {activiteit.beschrijving && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Beschrijving</div>
              <p style={{ fontSize: 14, color: 'var(--text)', lineHeight: 1.7, margin: 0, whiteSpace: 'pre-wrap' }}>
                {activiteit.beschrijving}
              </p>
            </div>
          )}

          {activiteit.materialen.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>Benodigdheden</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {activiteit.materialen.map((m, i) => (
                  <span key={i} style={{ padding: '4px 12px', borderRadius: 20, background: config.bg, color: config.kleur, fontSize: 12, fontWeight: 500, border: `1px solid ${config.kleur}30` }}>
                    {m}
                  </span>
                ))}
              </div>
            </div>
          )}

          {!activiteit.beschrijving && activiteit.materialen.length === 0 && (
            <p style={{ fontSize: 13, color: 'var(--text-muted)', fontStyle: 'italic', textAlign: 'center', padding: '16px 0' }}>
              Geen extra informatie beschikbaar.
            </p>
          )}

          {activiteit.activiteit_id && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
              <ActiviteitBijlagen activiteitId={activiteit.activiteit_id} magBewerken={false} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Groepen Modal ────────────────────────────────────────────────────────────

function GroepenModal({ locatie, groepen, onToevoegen, onHernoemen, onVerwijderen, onClose }: {
  locatie: string
  groepen: WeekGroep[]
  onToevoegen: (naam: string) => void | Promise<void>
  onHernoemen: (id: string, naam: string) => void | Promise<void>
  onVerwijderen: (groep: WeekGroep) => void | Promise<void>
  onClose: () => void
}) {
  const [nieuweNaam, setNieuweNaam] = useState('')
  const [bewerktId, setBewerktId] = useState<string | null>(null)
  const [bewerktNaam, setBewerktNaam] = useState('')

  async function voegToe() {
    if (!nieuweNaam.trim()) return
    await onToevoegen(nieuweNaam)
    setNieuweNaam('')
  }

  async function slaHernoemOp(g: WeekGroep) {
    if (bewerktNaam.trim() && bewerktNaam.trim() !== g.naam) await onHernoemen(g.id, bewerktNaam)
    setBewerktId(null)
  }

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 440 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 30, height: 30, borderRadius: 7, background: 'var(--primary-xlight)', color: 'var(--primary-text)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Users size={16} />
            </div>
            <div>
              <span className="card-title">Groepen</span>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{locatie}</div>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0, lineHeight: 1.6 }}>
            Elke groep heeft haar eigen weekactiviteiten en thema, bijvoorbeeld een 4+ en een 8+ groep.
            Zodra je de eerste groep toevoegt, verdwijnt het tabblad &quot;Algemeen&quot; — de planning die daar al onder stond blijft bewaard en komt terug zodra je alle groepen weer verwijdert.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {groepen.length === 0 && (
              <p style={{ fontSize: 13, color: 'var(--text-muted)', fontStyle: 'italic', textAlign: 'center', padding: '12px 0', margin: 0 }}>
                Nog geen groepen voor deze locatie.
              </p>
            )}
            {groepen.map(g => (
              <div key={g.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)' }}>
                {bewerktId === g.id ? (
                  <>
                    <input
                      className="form-input"
                      style={{ flex: 1 }}
                      value={bewerktNaam}
                      onChange={e => setBewerktNaam(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') slaHernoemOp(g); if (e.key === 'Escape') setBewerktId(null) }}
                      autoFocus
                    />
                    <button className="btn btn-primary btn-sm" onClick={() => slaHernoemOp(g)}>Opslaan</button>
                    <button className="btn btn-sm" onClick={() => setBewerktId(null)}>Annuleren</button>
                  </>
                ) : (
                  <>
                    <span style={{ flex: 1, fontSize: 13, fontWeight: 500 }}>{g.naam}</span>
                    <button className="btn btn-sm" onClick={() => { setBewerktId(g.id); setBewerktNaam(g.naam) }} title="Hernoemen">
                      <Pencil size={12} />
                    </button>
                    <button className="btn btn-sm" style={{ color: '#DC2626', borderColor: '#FECACA' }} onClick={() => onVerwijderen(g)} title="Verwijderen">
                      <Trash2 size={12} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
            <input
              className="form-input"
              style={{ flex: 1 }}
              value={nieuweNaam}
              onChange={e => setNieuweNaam(e.target.value)}
              placeholder="Nieuwe groep — bijv. 4+ of 8+"
              onKeyDown={e => e.key === 'Enter' && voegToe()}
            />
            <button className="btn btn-primary" onClick={voegToe} disabled={!nieuweNaam.trim()}>
              <Plus size={13} /> Toevoegen
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Instellingen Modal — week- of dagweergave ───────────────────────────────

function InstellingenModal({ locatie, weergave, onWijzig, onClose }: {
  locatie: string
  weergave: Weergave
  onWijzig: (weergave: Weergave) => void | Promise<void>
  onClose: () => void
}) {
  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 440 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 30, height: 30, borderRadius: 7, background: 'var(--primary-xlight)', color: 'var(--primary-text)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Settings size={16} />
            </div>
            <div>
              <span className="card-title">Instellingen</span>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{locatie}</div>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>
              Weekactiviteiten invullen
            </div>
            <div style={{ display: 'flex', gap: 8, padding: 4, background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)' }}>
              {([
                { waarde: 'week' as const, label: '📅 Per week' },
                { waarde: 'dag' as const, label: '🗓️ Per dag' },
              ]).map(optie => (
                <button
                  key={optie.waarde}
                  onClick={() => onWijzig(optie.waarde)}
                  style={{
                    flex: 1, padding: '9px 10px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600,
                    background: weergave === optie.waarde ? 'var(--primary)' : 'transparent',
                    color: weergave === optie.waarde ? '#fff' : 'var(--text)',
                    transition: 'all 0.12s',
                  }}
                >
                  {optie.label}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '10px 0 0', lineHeight: 1.6 }}>
              {weergave === 'week'
                ? 'Eén knutsel-/kookactiviteit en één groepsspel voor de hele week.'
                : 'Een eigen knutsel-/kookactiviteit en groepsspel voor elke doordeweekse dag (maandag t/m vrijdag).'}
              {' '}Deze instelling geldt voor iedereen bij {locatie || 'deze locatie'}.
            </p>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="btn" onClick={onClose}>Sluiten</button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Export Modal — meerdere weken in één PDF ─────────────────────────────────

interface ExportRij {
  planning: WeekPlanning
  groepNaam: string | null
  aantalActiviteiten: number
}

function ExportModal({ locatie, groepen, actieveGroepId, startWeek, weergave, onKlaar, onFout, onClose }: {
  locatie: string
  groepen: WeekGroep[]
  actieveGroepId: string | null
  startWeek: string
  weergave: Weergave
  onKlaar: (bericht: string) => void
  onFout: (bericht: string) => void
  onClose: () => void
}) {
  const eindStandaard = (() => { const d = new Date(startWeek); d.setDate(d.getDate() + 21); return toDateStr(d) })()

  const [vanWeek, setVanWeek] = useState(startWeek)
  const [totWeek, setTotWeek] = useState(eindStandaard)
  const [groepKeuze, setGroepKeuze] = useState<'huidig' | 'alle'>(groepen.length > 0 ? 'alle' : 'huidig')
  const [metFotos, setMetFotos] = useState(true)
  const [rijen, setRijen] = useState<ExportRij[]>([])
  const [geselecteerd, setGeselecteerd] = useState<string[]>([])
  const [laden, setLaden] = useState(false)
  const [bezig, setBezig] = useState<string | null>(null)

  const groepNaamVan = useCallback((id: string | null) => groepen.find(g => g.id === id)?.naam ?? null, [groepen])

  // ── Beschikbare planningen in de gekozen periode ophalen ────────────────────
  useEffect(() => {
    let afgebroken = false
    async function laad() {
      if (!locatie || !vanWeek || !totWeek || vanWeek > totWeek) { setRijen([]); setGeselecteerd([]); return }
      setLaden(true)
      const supabase = getSupabase()

      const basis = supabase
        .from('week_planningen')
        .select('*')
        .eq('locatie_naam', locatie)
        .gte('week_start', vanWeek)
        .lte('week_start', totWeek)
        .order('week_start')

      const { data } = await (groepKeuze === 'alle'
        ? basis
        : actieveGroepId ? basis.eq('groep_id', actieveGroepId) : basis.is('groep_id', null))

      const planningen = (data ?? []) as WeekPlanning[]
      let tellingen: Record<string, number> = {}
      if (planningen.length > 0) {
        const { data: acts } = await supabase
          .from('week_activiteiten')
          .select('planning_id')
          .in('planning_id', planningen.map(p => p.id))
        tellingen = (acts ?? []).reduce((acc: Record<string, number>, a: { planning_id: string }) => {
          acc[a.planning_id] = (acc[a.planning_id] ?? 0) + 1
          return acc
        }, {})
      }

      if (afgebroken) return
      const lijst: ExportRij[] = planningen.map(p => ({
        planning: p,
        groepNaam: groepNaamVan(p.groep_id),
        aantalActiviteiten: tellingen[p.id] ?? 0,
      }))
      setRijen(lijst)
      setGeselecteerd(lijst.map(r => r.planning.id))
      setLaden(false)
    }
    laad()
    return () => { afgebroken = true }
  }, [locatie, vanWeek, totWeek, groepKeuze, actieveGroepId, groepNaamVan])

  function wisselWeek(id: string) {
    setGeselecteerd(huidig => huidig.includes(id) ? huidig.filter(x => x !== id) : [...huidig, id])
  }

  // ── Exporteren ──────────────────────────────────────────────────────────────
  async function exporteer() {
    const teExporteren = rijen.filter(r => geselecteerd.includes(r.planning.id))
    if (teExporteren.length === 0) return

    setBezig(`Bezig… 0 / ${teExporteren.length}`)
    try {
      const { data: acts } = await getSupabase()
        .from('week_activiteiten')
        .select('*')
        .in('planning_id', teExporteren.map(r => r.planning.id))
      const perPlanning = ((acts ?? []) as WeekActiviteit[]).reduce((acc: Record<string, WeekActiviteit[]>, a) => {
        (acc[a.planning_id] ??= []).push(a)
        return acc
      }, {})

      const items: ExportItem[] = teExporteren.map(r => ({
        planning: r.planning,
        activiteiten: perPlanning[r.planning.id] ?? [],
        groepNaam: r.groepNaam,
        weergave,
      }))

      const eersteWeek = items[0].planning.week_start
      const laatsteWeek = items[items.length - 1].planning.week_start
      const periode = eersteWeek === laatsteWeek ? eersteWeek : `${eersteWeek}_tm_${laatsteWeek}`

      await exportPDF(items, {
        metFotos,
        bestandsnaam: `Weekplanningen_${locatie.replace(/[^a-zA-Z0-9]+/g, '-')}_${periode}.pdf`,
        ondertitel: `De Theepot — Weekplanningen ${locatie}`,
        opVoortgang: (klaar, totaal) => setBezig(`Bezig… ${klaar} / ${totaal}`),
      })

      onKlaar(`${items.length} weekplanning${items.length === 1 ? '' : 'en'} geëxporteerd!`)
      onClose()
    } catch {
      onFout('Exporteren mislukt. Probeer het opnieuw.')
    } finally {
      setBezig(null)
    }
  }

  const alleGeselecteerd = rijen.length > 0 && geselecteerd.length === rijen.length

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget && !bezig) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <div>
            <div className="card-title">Weekplanningen exporteren</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{locatie} — meerdere weken in één PDF</div>
          </div>
          <button onClick={() => !bezig && onClose()} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* Periode */}
          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Van week</label>
              <input
                className="form-input"
                type="date"
                value={vanWeek}
                onChange={e => e.target.value && setVanWeek(toDateStr(maandaagVanWeek(new Date(e.target.value))))}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Tot en met week</label>
              <input
                className="form-input"
                type="date"
                value={totWeek}
                onChange={e => e.target.value && setTotWeek(toDateStr(maandaagVanWeek(new Date(e.target.value))))}
              />
            </div>
          </div>

          {/* Groepen */}
          {groepen.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Groepen</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {([
                  { waarde: 'alle' as const, label: 'Alle groepen' },
                  { waarde: 'huidig' as const, label: actieveGroepId ? (groepen.find(g => g.id === actieveGroepId)?.naam ?? 'Huidige groep') : 'Algemeen' },
                ]).map(optie => (
                  <button
                    key={optie.waarde}
                    onClick={() => setGroepKeuze(optie.waarde)}
                    style={{ padding: '5px 14px', borderRadius: 20, fontSize: 12, fontWeight: 500, cursor: 'pointer', border: '1.5px solid', borderColor: groepKeuze === optie.waarde ? 'var(--primary)' : 'var(--border-dark)', background: groepKeuze === optie.waarde ? 'var(--primary-xlight)' : 'var(--bg-card)', color: groepKeuze === optie.waarde ? 'var(--primary-text)' : 'var(--text)' }}
                  >
                    {optie.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Foto's */}
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 10 }}>
            <input type="checkbox" checked={metFotos} onChange={e => setMetFotos(e.target.checked)} />
            <span>
              <span style={{ fontSize: 13, fontWeight: 600 }}>Foto&apos;s meenemen</span>
              <span style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)' }}>Zet de afbeelding van elke activiteit in de PDF (duurt iets langer)</span>
            </span>
          </label>

          {/* Weken */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Weken ({geselecteerd.length} van {rijen.length})
              </div>
              {rijen.length > 0 && (
                <button className="btn btn-sm" style={{ fontSize: 11, padding: '3px 10px' }} onClick={() => setGeselecteerd(alleGeselecteerd ? [] : rijen.map(r => r.planning.id))}>
                  {alleGeselecteerd ? 'Niets selecteren' : 'Alles selecteren'}
                </button>
              )}
            </div>

            {laden ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>Laden…</p>
            ) : rijen.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)', fontStyle: 'italic', margin: 0 }}>
                Geen weekplanningen gevonden in deze periode.
              </p>
            ) : (
              <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 10 }}>
                {rijen.map(r => {
                  const aan = geselecteerd.includes(r.planning.id)
                  return (
                    <label
                      key={r.planning.id}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderBottom: '1px solid var(--border)', cursor: 'pointer', background: aan ? 'var(--primary-xlight)' : 'transparent' }}
                    >
                      <input type="checkbox" checked={aan} onChange={() => wisselWeek(r.planning.id)} />
                      <span style={{ flex: 1 }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{fmtWeek(r.planning.week_start)}</span>
                        <span style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)' }}>
                          {r.groepNaam ?? 'Algemeen'}
                          {r.planning.thema ? ` · ${r.planning.thema}` : ''}
                          {` · ${r.aantalActiviteiten} activiteit${r.aantalActiviteiten === 1 ? '' : 'en'}`}
                        </span>
                      </span>
                      {aan && <Check size={14} style={{ color: 'var(--primary)' }} />}
                    </label>
                  )
                })}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', paddingTop: 4 }}>
            <button className="btn" onClick={onClose} disabled={!!bezig}>Annuleren</button>
            <button className="btn btn-primary" onClick={exporteer} disabled={!!bezig || geselecteerd.length === 0}>
              <Download size={14} /> {bezig ?? `Exporteren (${geselecteerd.length})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
