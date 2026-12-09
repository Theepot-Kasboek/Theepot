'use client'

import { useState, useEffect, useCallback } from 'react'
import ActiviteitBijlagen from '@/components/ActiviteitBijlagen'
import { uploadActiviteitAfbeelding } from '@/lib/afbeelding-upload'
import { getSupabase } from '@/lib/supabase'
import { useAuth } from '@/components/AuthProvider'
import Topbar from '@/components/Topbar'
import Toast from '@/components/Toast'
import {
  Plus, X, ChevronDown, ChevronRight, Trash2,
  Calendar, Download, Eye, Upload, Pencil, GripVertical, Settings,
  BookOpen, ArrowLeft, Send, Search, Package
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

interface Planning {
  id: string
  naam: string
  vakantie: string
  thema: string
  start_datum: string
  eind_datum: string
  gepubliceerd: boolean
  aangemaakt_door: string | null
  aangemaakt_op: string
  start_datum_noord: string | null
  eind_datum_noord: string | null
  subthema_modus: SubthemaModus
}

type Regio = 'midden' | 'noord'
type SubthemaModus = 'week' | 'dag'

interface Week {
  id: string
  planning_id: string
  week_nummer: number
  naam: string
  dag_subthemas: Partial<Record<Dag, string>> | null
  gesloten_dagen: Partial<Record<Dag, boolean>> | null
}

interface VakantieActiviteit {
  id: string
  week_id: string
  dag: Dag
  volgorde: number
  categorie: string
  naam: string
  beschrijving: string | null
  benodigdheden: string[]
  activiteit_id: string | null
  afbeelding_pad?: string | null
}

interface BibliotheekActiviteit {
  id: string
  naam: string
  categorie: string
  thema: string | string[]
  tijdsduur: number
  materialen: string[]
  beschrijving: string | null
  stappen: string[]
  groepsgrootte: string | null
  leeftijd: string | null
}

type Dag = 'maandag' | 'dinsdag' | 'woensdag' | 'donderdag' | 'vrijdag'
const DAGEN: Dag[] = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag']
const DAG_KORT: Record<Dag, string> = { maandag: 'Ma', dinsdag: 'Di', woensdag: 'Wo', donderdag: 'Do', vrijdag: 'Vr' }
const DAG_LABEL: Record<Dag, string> = { maandag: 'Maandag', dinsdag: 'Dinsdag', woensdag: 'Woensdag', donderdag: 'Donderdag', vrijdag: 'Vrijdag' }

const STANDAARD_VAKANTIES = ['Herfstvakantie', 'Kerstvakantie', 'Voorjaarsvakantie', 'Meivakantie', 'Zomervakantie']
const STANDAARD_CATEGORIEEN = ['Knutsel', 'Groepsspel', 'Buiten', 'Koken', 'Overig']

function fmtDatum(d: string) {
  return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })
}

// ─── Hoofd component ──────────────────────────────────────────────────────────

export default function VakantieplanningenPage() {
  const { profiel, rechten, isSuperadmin } = useAuth()
  const magBewerken = isSuperadmin || rechten.pagina_vakantieplanningen === 'bewerken'
  const magZien = isSuperadmin || rechten.pagina_vakantieplanningen === 'lezen' || rechten.pagina_vakantieplanningen === 'bewerken'
  const magExporteren = isSuperadmin || rechten.vakantie_exporteren === true

  const [planningen, setPlanningen] = useState<Planning[]>([])
  const [actievePlanning, setActievePlanning] = useState<Planning | null>(null)
  const [actieveRegio, setActieveRegio] = useState<Regio>('midden')
  const [tekstGrootte, setTekstGrootte] = useState(16)
  const [weken, setWeken] = useState<Week[]>([])
  const [activiteiten, setActiviteiten] = useState<VakantieActiviteit[]>([])
  const [bibliotheek, setBibliotheek] = useState<BibliotheekActiviteit[]>([])
  const [laden, setLaden] = useState(false)
  const [actieveWeek, setActieveWeek] = useState<string | null>(null)
  const [weergave, setWeergave] = useState<'overzicht' | 'document' | 'benodigdheden'>('overzicht')
  const [toast, setToast] = useState<{ bericht: string; type: 'success' | 'error' } | null>(null)
  const [vakanties, setVakanties] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const opgeslagen = localStorage.getItem('theepot_vakanties')
      if (opgeslagen) return JSON.parse(opgeslagen)
    }
    return STANDAARD_VAKANTIES
  })

  function voegVakantieTypeToe(naam: string) {
    const nieuw = [...vakanties, naam].sort()
    setVakanties(nieuw)
    localStorage.setItem('theepot_vakanties', JSON.stringify(nieuw))
  }

  function verwijderVakantieType(naam: string) {
    const nieuw = vakanties.filter(v => v !== naam)
    setVakanties(nieuw)
    localStorage.setItem('theepot_vakanties', JSON.stringify(nieuw))
  }

  // Modals
  const [nieuwePlanningModal, setNieuwePlanningModal] = useState(false)
  const [nieuweWeekModal, setNieuweWeekModal] = useState(false)
  const [activiteitModal, setActiviteitModal] = useState<{ weekId: string; dag: Dag } | null>(null)
  const [jsonImportModal, setJsonImportModal] = useState<{ weekId: string; dag: Dag } | null>(null)
  const [instellingenModal, setInstellingenModal] = useState(false)
  const [bewerkActiviteit, setBewerkActiviteit] = useState<VakantieActiviteit | null>(null)

  // ── Data ophalen ────────────────────────────────────────────────────────────

  const haalPlanningenOp = useCallback(async () => {
    const { data } = await getSupabase().from('vakantie_planningen').select('*').order('start_datum', { ascending: false })
    setPlanningen((data ?? []) as Planning[])
  }, [])

  const haalWekenOp = useCallback(async (planningId: string) => {
    const { data } = await getSupabase().from('vakantie_weken').select('*').eq('planning_id', planningId).order('week_nummer')
    setWeken((data ?? []) as Week[])
    if (data && data.length > 0) setActieveWeek(data[0].id)
  }, [])

  const haalActiviteitenOp = useCallback(async (planningId: string) => {
    const weekIds = weken.map(w => w.id)
    if (weekIds.length === 0) return
    const { data } = await getSupabase().from('vakantie_activiteiten').select('*').in('week_id', weekIds).order('volgorde')
    const vakActs = (data ?? []) as VakantieActiviteit[]

    // Haal afbeeldingen op: bibliotheek heeft voorrang, anders eigen afbeelding_pad
    const actIds = vakActs.filter(a => a.activiteit_id).map(a => a.activiteit_id as string)
    if (actIds.length > 0) {
      const { data: bibActs } = await getSupabase().from('activiteiten').select('id,afbeelding_pad').in('id', actIds)
      const afbMap: Record<string, string> = {}
      for (const b of bibActs ?? []) if (b.afbeelding_pad) afbMap[b.id] = b.afbeelding_pad
      setActiviteiten(vakActs.map(a => ({
        ...a,
        // Gebruik bibliotheekfoto als die er is, anders eigen afbeelding_pad
        afbeelding_pad: (a.activiteit_id && afbMap[a.activiteit_id]) || a.afbeelding_pad || null
      })))
    } else {
      setActiviteiten(vakActs)
    }
  }, [weken])

  const haalBibliotheekOp = useCallback(async () => {
    const { data } = await getSupabase().from('activiteiten').select('id, naam, categorie, thema, tijdsduur, materialen, beschrijving, stappen, groepsgrootte, leeftijd').order('naam')
    setBibliotheek((data ?? []) as BibliotheekActiviteit[])
  }, [])

  useEffect(() => { haalPlanningenOp(); haalBibliotheekOp() }, [haalPlanningenOp, haalBibliotheekOp])
  useEffect(() => { if (actievePlanning) haalWekenOp(actievePlanning.id) }, [actievePlanning, haalWekenOp])
  useEffect(() => { if (actievePlanning) haalActiviteitenOp(actievePlanning.id) }, [weken, actievePlanning, haalActiviteitenOp])

  // ── Acties ──────────────────────────────────────────────────────────────────

  async function maakPlanning(data: Omit<Planning, 'id' | 'aangemaakt_door' | 'aangemaakt_op'>) {
    const { data: nieuw, error } = await getSupabase().from('vakantie_planningen').insert({ ...data, aangemaakt_door: profiel?.id }).select().single()
    if (error) { setToast({ bericht: 'Mislukt: ' + error.message, type: 'error' }); return }
    setToast({ bericht: `${data.naam} aangemaakt!`, type: 'success' })
    setNieuwePlanningModal(false)
    await haalPlanningenOp()
    setActievePlanning(nieuw as Planning)
  }

  async function verwijderPlanning(id: string) {
    if (!confirm('Planning verwijderen? Alle weken en activiteiten gaan verloren.')) return
    await getSupabase().from('vakantie_planningen').delete().eq('id', id)
    setActievePlanning(null)
    setWeken([])
    setActiviteiten([])
    await haalPlanningenOp()
    setToast({ bericht: 'Planning verwijderd.', type: 'success' })
  }

  // Voegt de activiteiten van een planning toe aan het centrale activiteitenbeheer.
  // Activiteiten die al gekoppeld zijn (activiteit_id) of op naam al bestaan, worden overgeslagen.
  const voegActiviteitenToeAanBeheer = useCallback(async (planningId: string) => {
    const supabase = getSupabase()
    const { data: wkData } = await supabase.from('vakantie_weken').select('id').eq('planning_id', planningId)
    const weekIds = (wkData ?? []).map(w => w.id)
    if (weekIds.length === 0) return { toegevoegd: 0, overgeslagen: 0 }

    const { data: vakActsData } = await supabase.from('vakantie_activiteiten').select('*').in('week_id', weekIds)
    const vakActs = (vakActsData ?? []) as VakantieActiviteit[]

    const { data: bibData } = await supabase.from('activiteiten').select('id, naam')
    const bestaandeNamen = new Set((bibData ?? []).map(b => b.naam.trim().toLowerCase()))

    const nieuw = vakActs.filter(a => !a.activiteit_id && !bestaandeNamen.has(a.naam.trim().toLowerCase()))
    const overgeslagen = vakActs.length - nieuw.length

    let toegevoegd = 0
    for (const a of nieuw) {
      const { data: ingevoegd, error } = await supabase.from('activiteiten').insert({
        naam: a.naam,
        beschrijving: a.beschrijving ?? '',
        categorie: a.categorie,
        thema: [],
        leeftijd: '4-12 jaar',
        tijdsduur: 30,
        groepsgrootte: '2-15 kinderen',
        materialen: a.benodigdheden ?? [],
        stappen: [],
        materiaal_aanwezig: (a.benodigdheden ?? []).length > 0,
        ai_gegenereerd: false,
        afbeelding_pad: a.afbeelding_pad ?? null,
      }).select().single()
      if (!error && ingevoegd) {
        await supabase.from('vakantie_activiteiten').update({ activiteit_id: ingevoegd.id }).eq('id', a.id)
        toegevoegd++
      }
    }

    await haalBibliotheekOp()
    if (actievePlanning?.id === planningId) await haalActiviteitenOp(planningId)

    return { toegevoegd, overgeslagen }
  }, [actievePlanning, haalBibliotheekOp, haalActiviteitenOp])

  async function togglePubliceer(planning: Planning) {
    const wordtGepubliceerd = !planning.gepubliceerd
    await getSupabase().from('vakantie_planningen').update({ gepubliceerd: wordtGepubliceerd }).eq('id', planning.id)
    setToast({ bericht: wordtGepubliceerd ? 'Planning gepubliceerd!' : 'Planning verborgen.', type: 'success' })
    await haalPlanningenOp()
    if (actievePlanning?.id === planning.id) {
      setActievePlanning({ ...actievePlanning, gepubliceerd: wordtGepubliceerd })
    }

    if (wordtGepubliceerd && confirm('Wil je de activiteiten van deze planning ook toevoegen aan activiteitenbeheer?')) {
      const { toegevoegd, overgeslagen } = await voegActiviteitenToeAanBeheer(planning.id)
      setToast({
        bericht: toegevoegd > 0
          ? `${toegevoegd} activiteit(en) toegevoegd aan activiteitenbeheer${overgeslagen > 0 ? ` (${overgeslagen} stonden er al in)` : ''}.`
          : 'Alle activiteiten stonden al in activiteitenbeheer.',
        type: 'success'
      })
    }
  }

  async function verwijderWeek(weekId: string) {
    if (!confirm('Week verwijderen? Alle activiteiten in deze week gaan verloren.')) return
    await getSupabase().from('vakantie_weken').delete().eq('id', weekId)
    if (actieveWeek === weekId) setActieveWeek(null)
    setToast({ bericht: 'Week verwijderd.', type: 'success' })
    await haalWekenOp(actievePlanning!.id)
  }

  async function maakWeek(naam: string) {
    if (!actievePlanning) return
    const weekNr = weken.length + 1
    const { error } = await getSupabase().from('vakantie_weken').insert({ planning_id: actievePlanning.id, week_nummer: weekNr, naam })
    if (error) { setToast({ bericht: 'Mislukt: ' + error.message, type: 'error' }); return }
    setNieuweWeekModal(false)
    setToast({ bericht: `Week ${weekNr} toegevoegd!`, type: 'success' })
    await haalWekenOp(actievePlanning.id)
  }

  async function bewerkWeekSubthema(weekId: string, data: { naam?: string; dag_subthemas?: Partial<Record<Dag, string>>; gesloten_dagen?: Partial<Record<Dag, boolean>> }) {
    if (!actievePlanning) return
    await getSupabase().from('vakantie_weken').update(data).eq('id', weekId)
    await haalWekenOp(actievePlanning.id)
  }

  async function voegActiviteitToe(data: Omit<VakantieActiviteit, 'id'>, bestand?: File | null) {
    const supabase = getSupabase()
    const insertData = { ...data, benodigdheden: data.benodigdheden ?? [] }
    const { data: nieuw, error } = await supabase.from('vakantie_activiteiten').insert(insertData).select().single()
    if (error) { setToast({ bericht: 'Mislukt: ' + error.message, type: 'error' }); return }

    if (bestand && nieuw) {
      if (data.activiteit_id) {
        // Bibliotheekactiviteit: upload naar activiteiten bucket
        await uploadActiviteitAfbeelding(data.activiteit_id, bestand)
      } else {
        // Handmatige activiteit: upload naar vakantie_activiteiten bucket
        const ext = bestand.name.split('.').pop()?.toLowerCase() || 'jpg'
        const pad = `vakantie/${nieuw.id}.${ext}`
        const { data: upData } = await supabase.storage.from('activiteit-afbeeldingen').upload(pad, bestand, { upsert: true })
        if (upData) await supabase.from('vakantie_activiteiten').update({ afbeelding_pad: upData.path }).eq('id', nieuw.id)
      }
    }

    setActiviteitModal(null)
    setToast({ bericht: 'Activiteit toegevoegd!', type: 'success' })
    await haalActiviteitenOp(actievePlanning!.id)
  }

  async function bewerkActiviteitOp(id: string, data: Partial<VakantieActiviteit>, bestand?: File | null) {
    const supabase = getSupabase()
    await supabase.from('vakantie_activiteiten').update(data).eq('id', id)

    if (bestand) {
      if (data.activiteit_id) {
        // Bibliotheekactiviteit: upload naar activiteiten bucket
        await uploadActiviteitAfbeelding(data.activiteit_id, bestand)
      } else {
        // Handmatige activiteit: upload naar vakantie_activiteiten bucket
        const ext = bestand.name.split('.').pop()?.toLowerCase() || 'jpg'
        const pad = `vakantie/${id}.${ext}`
        const { data: upData } = await supabase.storage.from('activiteit-afbeeldingen').upload(pad, bestand, { upsert: true })
        if (upData) await supabase.from('vakantie_activiteiten').update({ afbeelding_pad: upData.path }).eq('id', id)
      }
    }

    setBewerkActiviteit(null)
    setActiviteitModal(null)
    await haalActiviteitenOp(actievePlanning!.id)
  }

  async function bewerkActiviteitTekst(id: string, data: { naam?: string; beschrijving?: string }) {
    setActiviteiten(prev => prev.map(a => a.id === id ? { ...a, ...data } : a))
    const supabase = getSupabase()
    await supabase.from('vakantie_activiteiten').update(data).eq('id', id)
  }

  async function verwijderActiviteit(id: string) {
    const supabase = getSupabase()
    const act = activiteiten.find(a => a.id === id)
    // Bij een losse activiteit (niet gekoppeld aan de activiteitenbank) horen de bijlagen
    // alleen bij deze week-activiteit, dus die ruimen we mee op.
    if (act && !act.activiteit_id) {
      const { data: bijlagen } = await supabase.from('activiteit_bijlagen').select('bestand_pad').eq('activiteit_id', id)
      if (bijlagen && bijlagen.length > 0) {
        await supabase.storage.from('activiteit-bijlagen').remove(bijlagen.map(b => b.bestand_pad))
      }
      await supabase.from('activiteit_bijlagen').delete().eq('activiteit_id', id)
    }
    await supabase.from('vakantie_activiteiten').delete().eq('id', id)
    await haalActiviteitenOp(actievePlanning!.id)
    setToast({ bericht: 'Verwijderd.', type: 'success' })
  }

  async function verplaatsActiviteit(activiteitId: string, naarDag: Dag, naarIndex: number) {
    const act = activiteiten.find(a => a.id === activiteitId)
    if (!act) return
    const vanDag = act.dag
    const weekId = act.week_id
    if (vanDag === naarDag) {
      const lijst = activiteitenVan(weekId, vanDag).filter(a => a.id !== activiteitId)
      const index = Math.max(0, Math.min(naarIndex, lijst.length))
      lijst.splice(index, 0, act)
      if (lijst.every((a, i) => a.volgorde === i)) return

      setActiviteiten(prev => prev.map(a => {
        const nieuweIndex = lijst.findIndex(x => x.id === a.id)
        return nieuweIndex === -1 ? a : { ...a, volgorde: nieuweIndex }
      }))
      const supabase = getSupabase()
      await Promise.all(lijst.map((a, i) => supabase.from('vakantie_activiteiten').update({ volgorde: i }).eq('id', a.id)))
    } else {
      const vanLijst = activiteitenVan(weekId, vanDag).filter(a => a.id !== activiteitId)
      const naarLijst = activiteitenVan(weekId, naarDag)
      const index = Math.max(0, Math.min(naarIndex, naarLijst.length))
      naarLijst.splice(index, 0, act)

      setActiviteiten(prev => prev.map(a => {
        if (a.id === activiteitId) return { ...a, dag: naarDag, volgorde: index }
        const iVan = vanLijst.findIndex(x => x.id === a.id)
        if (iVan !== -1) return { ...a, volgorde: iVan }
        const iNaar = naarLijst.findIndex(x => x.id === a.id)
        if (iNaar !== -1) return { ...a, volgorde: iNaar }
        return a
      }))
      const supabase = getSupabase()
      await Promise.all([
        supabase.from('vakantie_activiteiten').update({ dag: naarDag, volgorde: index }).eq('id', activiteitId),
        ...vanLijst.map((a, i) => supabase.from('vakantie_activiteiten').update({ volgorde: i }).eq('id', a.id)),
        ...naarLijst.filter(a => a.id !== activiteitId).map((a) => {
          const i = naarLijst.findIndex(x => x.id === a.id)
          return supabase.from('vakantie_activiteiten').update({ volgorde: i }).eq('id', a.id)
        }),
      ])
    }
  }

  async function importeerJsonActiviteiten(weekId: string, dag: Dag, json: string) {
    try {
      const arr = JSON.parse(json)
      const items = Array.isArray(arr) ? arr : [arr]
      const huidigeVolgorde = activiteiten.filter(a => a.week_id === weekId && a.dag === dag).length

      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        await getSupabase().from('vakantie_activiteiten').insert({
          week_id: weekId,
          dag,
          volgorde: huidigeVolgorde + i,
          categorie: item.categorie || 'Overig',
          naam: item.naam || item.name || 'Activiteit',
          beschrijving: item.beschrijving || item.description || null,
          activiteit_id: null,
        })
      }
      setJsonImportModal(null)
      setToast({ bericht: `${items.length} activiteiten geïmporteerd!`, type: 'success' })
      await haalActiviteitenOp(actievePlanning!.id)
    } catch {
      setToast({ bericht: 'Ongeldige JSON', type: 'error' })
    }
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  function activiteitenVan(weekId: string, dag: Dag) {
    return activiteiten.filter(a => a.week_id === weekId && a.dag === dag).sort((a, b) => a.volgorde - b.volgorde)
  }

  const actiefStartDatum = actieveRegio === 'noord' && actievePlanning?.start_datum_noord
    ? actievePlanning.start_datum_noord
    : actievePlanning?.start_datum ?? ''

  function dagDatumStr(week: Week, dag: Dag): string {
    if (!actievePlanning) return ''
    try {
      const start = new Date(actiefStartDatum || actievePlanning.start_datum)
      const eersteMA = new Date(start)
      if (start.getDay() === 0) {
        // Zondag: startdatum valt in het weekend vóór de vakantieweek, dus naar de volgende maandag.
        eersteMA.setDate(start.getDate() + 1)
      } else if (start.getDay() === 6) {
        // Zaterdag: zelfde reden, naar de maandag erna.
        eersteMA.setDate(start.getDate() + 2)
      } else {
        const dow = start.getDay() - 1
        eersteMA.setDate(start.getDate() - dow)
      }
      const dagIdx = DAGEN.indexOf(dag)
      const target = new Date(eersteMA)
      target.setDate(eersteMA.getDate() + (week.week_nummer - 1) * 7 + dagIdx)
      return target.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
    } catch { return '' }
  }

  // ─── OVERZICHT tabblad ────────────────────────────────────────────────────────

  // Geen toegang
  if (!magZien) {
    return (
      <>
        <Topbar titel="Vakantieplanningen" subtitel="Geen toegang" />
        <div className="page-content">
          <div className="empty-state">
            <Calendar size={36} />
            <h3>Geen toegang</h3>
            <p>Je hebt geen toegang tot de vakantieplanningen.</p>
          </div>
        </div>
      </>
    )
  }

  // Planningenlijst (niet-bewerkende gebruikers zien alleen gepubliceerde)
  const zichtbarePlanningen = magBewerken ? planningen : planningen.filter(p => p.gepubliceerd)

  if (!actievePlanning) {
    return (
      <>
        <Topbar
          titel="Vakantieplanningen"
          subtitel={`${zichtbarePlanningen.length} planning${zichtbarePlanningen.length !== 1 ? 'en' : ''}`}
          acties={
            magBewerken ? (
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <button className="btn btn-primary" onClick={() => setNieuwePlanningModal(true)}>
                  <Plus size={14} /> Nieuwe planning
                </button>
              </div>
            ) : undefined
          }
        />
        <div className="page-content">
          {zichtbarePlanningen.length === 0 ? (
            <div className="empty-state">
              <Calendar size={36} />
              <h3>{magBewerken ? 'Geen planningen' : 'Geen gepubliceerde planningen'}</h3>
              <p>{magBewerken ? 'Maak een eerste vakantieplanning aan.' : 'Er zijn nog geen planningen beschikbaar gesteld.'}</p>
              {magBewerken && (
                <button className="btn btn-primary" onClick={() => setNieuwePlanningModal(true)}>
                  <Plus size={14} /> Nieuwe planning
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
              {zichtbarePlanningen.map(p => (
                <div
                  key={p.id}
                  className="card"
                  style={{ cursor: 'pointer', transition: 'border-color 0.15s', opacity: !p.gepubliceerd && magBewerken ? 0.75 : 1 }}
                  onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
                  onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}
                >
                  <div style={{ height: 4, background: p.gepubliceerd ? 'var(--primary)' : 'var(--border-dark)', borderRadius: '12px 12px 0 0' }} />
                  <div style={{ padding: '16px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                          <div style={{ fontFamily: 'Sora, sans-serif', fontSize: 15, fontWeight: 700 }}>{p.naam}</div>
                          {magBewerken && (
                            <span style={{ padding: '2px 8px', borderRadius: 20, fontSize: 10, fontWeight: 600, background: p.gepubliceerd ? 'var(--primary-light)' : 'var(--bg)', color: p.gepubliceerd ? 'var(--primary-text)' : 'var(--text-muted)', border: '1px solid var(--border)' }}>
                              {p.gepubliceerd ? '● Gepubliceerd' : '○ Concept'}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.vakantie} — {p.thema}</div>
                      </div>
                      {magBewerken && (
                        <button onClick={e => { e.stopPropagation(); verwijderPlanning(p.id) }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', opacity: 0.5, padding: 4, display: 'flex', flexShrink: 0 }}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 14 }}>
                      📅 {fmtDatum(p.start_datum)} — {fmtDatum(p.eind_datum)}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setActievePlanning(p)}>
                        {magBewerken ? 'Openen' : 'Bekijken'} <ChevronRight size={14} />
                      </button>
                      {magBewerken && (
                        <button
                          className="btn"
                          style={{ padding: '7px 10px' }}
                          onClick={e => { e.stopPropagation(); togglePubliceer(p) }}
                          title={p.gepubliceerd ? 'Verbergen' : 'Publiceren'}
                        >
                          {p.gepubliceerd ? <Eye size={14} style={{ opacity: 0.5 }} /> : <Send size={14} color="var(--primary)" />}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {nieuwePlanningModal && (
          <NieuwePlanningModal
          vakanties={vakanties}
          onVakantieToevoegen={voegVakantieTypeToe}
          onVakantieVerwijderen={verwijderVakantieType} onSave={maakPlanning} onClose={() => setNieuwePlanningModal(false)} />
        )}
        {toast && <Toast bericht={toast.bericht} type={toast.type} onClose={() => setToast(null)} />}
      </>
    )
  }

  // ─── Planning geopend ────────────────────────────────────────────────────────

  const actieveWeekObj = weken.find(w => w.id === actieveWeek)

  // Niet-bewerkende gebruikers zien alleen de leesweergaven (document / benodigdheden)
  if (!magBewerken && weergave === 'overzicht') {
    setWeergave('document')
  }

  return (
    <>
      <Topbar
        titel={actievePlanning.naam}
        subtitel={`${actievePlanning.vakantie} · ${actievePlanning.thema}`}
        acties={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {/* Thema bewerken */}
            {magBewerken && (
              <button className="btn btn-sm" onClick={() => setInstellingenModal(true)}>
                <Settings size={13} /> Instellingen
              </button>
            )}
            {/* Tekstgrootte */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'var(--bg)', border: '1px solid var(--border-dark)', borderRadius: 10, padding: '5px 10px' }}>
              <button onClick={() => setTekstGrootte(g => Math.max(12, g - 1))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700, padding: '0 4px', lineHeight: 1 }}>A−</button>
              <input type="range" min={12} max={28} value={tekstGrootte} onChange={e => setTekstGrootte(Number(e.target.value))} style={{ width: 80, accentColor: 'var(--primary)', cursor: 'pointer' }} />
              <span style={{ fontSize: 12, color: 'var(--primary-text)', fontWeight: 600, minWidth: 28, textAlign: 'center', background: 'var(--primary-light)', borderRadius: 6, padding: '1px 6px' }}>{tekstGrootte}</span>
              <button onClick={() => setTekstGrootte(g => Math.min(28, g + 1))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 17, fontWeight: 700, padding: '0 4px', lineHeight: 1 }}>A+</button>
            </div>
            {/* Gepubliceerd badge */}
            {magBewerken && (
              <span style={{ padding: '4px 12px', borderRadius: 20, fontSize: 11, fontWeight: 600, background: actievePlanning.gepubliceerd ? 'var(--primary-light)' : 'var(--bg)', color: actievePlanning.gepubliceerd ? 'var(--primary-text)' : 'var(--text-muted)', border: '1px solid var(--border)' }}>
                {actievePlanning.gepubliceerd ? '● Gepubliceerd' : '○ Concept'}
              </span>
            )}
            {/* Publiceer knop */}
            {magBewerken && (
              <button className="btn" onClick={() => togglePubliceer(actievePlanning)}>
                {actievePlanning.gepubliceerd ? <><Eye size={14} style={{ opacity: 0.5 }} /> Verbergen</> : <><Send size={14} color="var(--primary)" /> Publiceren</>}
              </button>
            )}
            {/* Weergave toggle — Overzicht alleen voor bewerkende gebruikers, Document/Benodigdheden voor iedereen */}
            <div style={{ display: 'flex', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
              {(magBewerken ? (['overzicht', 'document', 'benodigdheden'] as const) : (['document', 'benodigdheden'] as const)).map(w => (
                <button key={w} onClick={() => setWeergave(w)} style={{ padding: '6px 12px', border: 'none', fontSize: 12, fontWeight: 500, cursor: 'pointer', background: weergave === w ? 'var(--primary)' : 'transparent', color: weergave === w ? '#fff' : 'var(--text-muted)', transition: 'all 0.12s', textTransform: 'capitalize' }}>
                  {w === 'overzicht' ? '📅 Overzicht' : w === 'document' ? '📄 Document' : '📦 Benodigdheden'}
                </button>
              ))}
            </div>
            <button className="btn" onClick={() => { setActievePlanning(null); setWeken([]); setActiviteiten([]) }}>
              <ArrowLeft size={14} /> Terug
            </button>
          </div>
        }
      />

      <div className="page-content">

        {/* Regio wisselaar */}
        {actievePlanning.start_datum_noord && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 14, alignItems: 'center', flexWrap: 'wrap', padding: '10px 14px', background: 'var(--bg-card)', borderRadius: 10, border: '1px solid var(--border)' }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>Regio:</span>
            {(['midden', 'noord'] as Regio[]).map(r => (
              <button key={r} onClick={() => setActieveRegio(r)}
                style={{ padding: '6px 16px', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', border: '1.5px solid', transition: 'all 0.12s',
                  borderColor: actieveRegio === r ? 'var(--primary)' : 'var(--border-dark)',
                  background: actieveRegio === r ? 'var(--primary)' : 'var(--bg-card)',
                  color: actieveRegio === r ? '#fff' : 'var(--text)' }}>
                {r === 'midden' ? '📍 Lisse / Hillegom' : '📍 Lisserbroek'}
              </button>
            ))}
            <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 4 }}>
              {actieveRegio === 'midden'
                ? `${fmtDatum(actievePlanning.start_datum)} – ${fmtDatum(actievePlanning.eind_datum)}`
                : `${fmtDatum(actievePlanning.start_datum_noord!)} – ${fmtDatum(actievePlanning.eind_datum_noord ?? actievePlanning.eind_datum)}`}
            </span>
          </div>
        )}

        {/* Week tabs */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
          {weken.map(w => (
            <div key={w.id} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <button
                onClick={() => setActieveWeek(w.id)}
                style={{ padding: '7px 16px', borderRadius: actieveWeek === w.id ? '8px 0 0 8px' : 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', border: '1.5px solid', borderRight: actieveWeek === w.id ? 'none' : undefined, transition: 'all 0.12s', borderColor: actieveWeek === w.id ? 'var(--primary)' : 'var(--border-dark)', background: actieveWeek === w.id ? 'var(--primary)' : 'var(--bg-card)', color: actieveWeek === w.id ? '#fff' : 'var(--text)' }}
              >
                Week {w.week_nummer} — {w.naam}
              </button>
              {magBewerken && (
                <button
                  onClick={() => verwijderWeek(w.id)}
                  title="Week verwijderen"
                  style={{ padding: '7px 8px', borderRadius: actieveWeek === w.id ? '0 8px 8px 0' : 8, fontSize: 13, cursor: 'pointer', border: '1.5px solid', transition: 'all 0.12s', borderColor: actieveWeek === w.id ? 'var(--primary)' : 'var(--border-dark)', background: actieveWeek === w.id ? 'var(--primary)' : 'var(--bg-card)', color: actieveWeek === w.id ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)', display: 'flex', alignItems: 'center' }}
                  onMouseEnter={e => (e.currentTarget.style.color = '#DC2626')}
                  onMouseLeave={e => (e.currentTarget.style.color = actieveWeek === w.id ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)')}
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          ))}
          {magBewerken && (
            <button className="btn btn-sm" onClick={() => setNieuweWeekModal(true)}>
              <Plus size={13} /> Week toevoegen
            </button>
          )}
        </div>

        {/* Weergave */}
        {weergave === 'overzicht' && magBewerken && actieveWeekObj && (
          <WeekOverzicht
            week={actieveWeekObj}
            activiteiten={activiteiten}
            planning={actievePlanning}
            dagDatumStr={dagDatumStr}
            onNieuw={(dag) => { setBewerkActiviteit(null); setActiviteitModal({ weekId: actieveWeekObj.id, dag }) }}
            onBewerk={(a) => { setBewerkActiviteit(a); setActiviteitModal({ weekId: a.week_id, dag: a.dag }) }}
            onVerwijder={verwijderActiviteit}
            onJsonImport={(dag) => setJsonImportModal({ weekId: actieveWeekObj.id, dag })}
            onSubthemaOp={bewerkWeekSubthema}
            onVerplaats={verplaatsActiviteit}
            bibliotheek={bibliotheek}
          />
        )}

        {(weergave === 'document' || (!magBewerken && weergave !== 'benodigdheden')) && (
          <DocumentWeergave
            planning={actievePlanning}
            weken={weken}
            activiteiten={activiteiten}
            dagDatumStr={dagDatumStr}
            tekstGrootte={tekstGrootte}
            magExporteren={magExporteren}
            magBewerken={magBewerken}
            onTekstOp={bewerkActiviteitTekst}
          />
        )}

        {weergave === 'benodigdheden' && (
          <BenodigdhedenLijst
            planning={actievePlanning}
            weken={weken}
            activiteiten={activiteiten}
          />
        )}
      </div>

      {/* Modals */}
      {nieuweWeekModal && (
        <NieuweWeekModal weekNr={weken.length + 1} onSave={maakWeek} onClose={() => setNieuweWeekModal(false)} />
      )}

      {activiteitModal && (
        <ActiviteitToevoegenModal
          weekId={activiteitModal.weekId}
          dag={activiteitModal.dag}
          activiteit={bewerkActiviteit}
          bibliotheek={bibliotheek}
          volgorde={activiteiten.filter(a => a.week_id === activiteitModal.weekId && a.dag === activiteitModal.dag).length}
          onSave={voegActiviteitToe}
          onBewerk={(id, data, bestand) => bewerkActiviteitOp(id, data, bestand)}
          onClose={() => { setActiviteitModal(null); setBewerkActiviteit(null) }}
        />
      )}

      {jsonImportModal && (
        <JsonDagImportModal
          dag={jsonImportModal.dag}
          onImport={(json) => importeerJsonActiviteiten(jsonImportModal.weekId, jsonImportModal.dag, json)}
          onClose={() => setJsonImportModal(null)}
        />
      )}

      {/* Thema bewerken modal */}
      {instellingenModal && actievePlanning && (
        <InstellingenModal
          vakanties={vakanties}
          onVakantieToevoegen={voegVakantieTypeToe}
          planning={actievePlanning}
          onToevoegenAanBeheer={() => voegActiviteitenToeAanBeheer(actievePlanning.id)}
          onSave={async (nieuwThema, nieuweVakantie, startNoord, eindNoord, subthemaModus) => {
            await getSupabase().from('vakantie_planningen').update({ thema: nieuwThema, vakantie: nieuweVakantie, start_datum_noord: startNoord, eind_datum_noord: eindNoord, subthema_modus: subthemaModus }).eq('id', actievePlanning.id)
            setActievePlanning({ ...actievePlanning, thema: nieuwThema, vakantie: nieuweVakantie, start_datum_noord: startNoord, eind_datum_noord: eindNoord, subthema_modus: subthemaModus })
            setInstellingenModal(false)
            setToast({ bericht: 'Instellingen bijgewerkt!', type: 'success' })
            await haalPlanningenOp()
          }}
          onClose={() => setInstellingenModal(false)}
        />
      )}

      {toast && <Toast bericht={toast.bericht} type={toast.type} onClose={() => setToast(null)} />}
    </>
  )
}

// ─── Week Overzicht tabel ─────────────────────────────────────────────────────

function WeekOverzicht({ week, activiteiten, planning, dagDatumStr, onNieuw, onBewerk, onVerwijder, onJsonImport, onSubthemaOp, onVerplaats, bibliotheek }: {
  week: Week
  activiteiten: VakantieActiviteit[]
  planning: Planning
  dagDatumStr: (week: Week, dag: Dag) => string
  onNieuw: (dag: Dag) => void
  onBewerk: (a: VakantieActiviteit) => void
  onVerwijder: (id: string) => void
  onJsonImport: (dag: Dag) => void
  onSubthemaOp: (weekId: string, data: { naam?: string; dag_subthemas?: Partial<Record<Dag, string>>; gesloten_dagen?: Partial<Record<Dag, boolean>> }) => void
  onVerplaats: (activiteitId: string, naarDag: Dag, naarIndex: number) => void
  bibliotheek: BibliotheekActiviteit[]
}) {
  const perDag = planning.subthema_modus === 'dag'
  const [weekNaamInput, setWeekNaamInput] = useState(week.naam)
  const [dagInputs, setDagInputs] = useState<Partial<Record<Dag, string>>>(week.dag_subthemas ?? {})
  const gesloten = week.gesloten_dagen ?? {}

  function toggleGesloten(dag: Dag) {
    onSubthemaOp(week.id, { gesloten_dagen: { ...gesloten, [dag]: !gesloten[dag] } })
  }
  const [gesleepteId, setGesleepteId] = useState<string | null>(null)
  const [dropDoel, setDropDoel] = useState<{ dag: Dag; rijIdx: number } | null>(null)

  useEffect(() => { setWeekNaamInput(week.naam) }, [week.id, week.naam])
  useEffect(() => { setDagInputs(week.dag_subthemas ?? {}) }, [week.id, week.dag_subthemas])

  function activiteitenVan(dag: Dag) {
    return activiteiten.filter(a => a.week_id === week.id && a.dag === dag).sort((a, b) => a.volgorde - b.volgorde)
  }

  const maxRijen = Math.max(...DAGEN.map(d => activiteitenVan(d).length), 1)

  return (
    <div>
      {/* Week header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
            <h2 style={{ fontFamily: 'Sora, sans-serif', fontSize: 18, fontWeight: 700, margin: 0 }}>
              Week {week.week_nummer}
            </h2>
            {!perDag && (
              <input
                className="form-input"
                value={weekNaamInput}
                onChange={e => setWeekNaamInput(e.target.value)}
                onBlur={() => weekNaamInput.trim() && weekNaamInput !== week.naam && onSubthemaOp(week.id, { naam: weekNaamInput.trim() })}
                placeholder="Subthema van de week..."
                style={{ maxWidth: 260, fontSize: 15, fontWeight: 600, padding: '5px 10px' }}
              />
            )}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {planning.thema} · {planning.vakantie}
          </div>
        </div>
      </div>

      {/* Tabel */}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
          <thead>
            <tr>

              {DAGEN.map((dag, i) => (
                <th key={dag} style={{ padding: '10px 12px', background: gesloten[dag] ? 'var(--text-muted)' : 'var(--primary)', color: '#fff', fontFamily: 'Sora, sans-serif', fontSize: 13, textAlign: 'left', border: '1px solid var(--primary-dark)', borderRadius: i === 0 ? '8px 0 0 0' : i === DAGEN.length - 1 ? '0 8px 0 0' : 0 }}>
                  <div style={{ fontWeight: 700 }}>{DAG_LABEL[dag]}</div>
                  <div style={{ fontSize: 11, opacity: 0.85, fontWeight: 400 }}>{dagDatumStr(week, dag)}</div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 400, marginTop: 4, cursor: 'pointer', opacity: 0.9 }}>
                    <input type="checkbox" checked={!!gesloten[dag]} onChange={() => toggleGesloten(dag)} style={{ margin: 0 }} />
                    Gesloten
                  </label>
                </th>
              ))}
            </tr>
            {perDag && (
              <tr>
                {DAGEN.map(dag => (
                  <th key={dag} style={{ padding: '6px 8px', background: 'var(--bg-card)', border: '1px solid var(--border)', fontWeight: 400 }}>
                    <input
                      className="form-input"
                      value={dagInputs[dag] ?? ''}
                      onChange={e => setDagInputs(prev => ({ ...prev, [dag]: e.target.value }))}
                      onBlur={() => {
                        if ((dagInputs[dag] ?? '') !== (week.dag_subthemas?.[dag] ?? '')) {
                          onSubthemaOp(week.id, { dag_subthemas: { ...(week.dag_subthemas ?? {}), [dag]: dagInputs[dag] ?? '' } })
                        }
                      }}
                      placeholder="Subthema..."
                      style={{ width: '100%', fontSize: 12, padding: '4px 8px', fontWeight: 500 }}
                    />
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {Array.from({ length: maxRijen }).map((_, rijIdx) => {
              const heeftInhoud = DAGEN.some(dag => activiteitenVan(dag)[rijIdx])
              return (
                <tr key={rijIdx} style={{ background: rijIdx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg)' }}>

                  {/* Dag kolommen */}
                  {DAGEN.map(dag => {
                    const act = activiteitenVan(dag)[rijIdx]
                    const isDropDoel = dropDoel?.dag === dag && dropDoel.rijIdx === rijIdx
                    if (gesloten[dag]) {
                      return (
                        <td key={dag} style={{ padding: '6px 10px', border: '1px solid var(--border)', verticalAlign: 'middle', minWidth: 140, background: 'var(--bg)' }}>
                          {rijIdx === 0 && (
                            <span style={{ color: 'var(--text-muted)', fontSize: 12, fontStyle: 'italic' }}>Gesloten — geen programma</span>
                          )}
                        </td>
                      )
                    }
                    return (
                      <td
                        key={dag}
                        style={{ padding: '6px 10px', border: '1px solid var(--border)', verticalAlign: 'middle', minWidth: 140, background: isDropDoel ? 'var(--primary-light)' : undefined, transition: 'background 0.1s' }}
                        onDragOver={e => { if (gesleepteId) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } }}
                        onDragEnter={e => { if (gesleepteId) { e.preventDefault(); setDropDoel({ dag, rijIdx }) } }}
                        onDragLeave={() => setDropDoel(prev => (prev?.dag === dag && prev.rijIdx === rijIdx ? null : prev))}
                        onDrop={e => {
                          e.preventDefault()
                          const id = e.dataTransfer.getData('text/plain')
                          setGesleepteId(null)
                          setDropDoel(null)
                          if (id) onVerplaats(id, dag, rijIdx)
                        }}
                      >
                        {act ? (
                          <div
                            draggable
                            onDragStart={e => { e.dataTransfer.setData('text/plain', act.id); e.dataTransfer.effectAllowed = 'move'; setGesleepteId(act.id) }}
                            onDragEnd={() => { setGesleepteId(null); setDropDoel(null) }}
                            style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'grab', opacity: gesleepteId === act.id ? 0.4 : 1 }}
                          >
                            <GripVertical size={12} style={{ color: 'var(--text-muted)', opacity: 0.5, flexShrink: 0 }} />
                            <span
                              onClick={() => onBewerk(act)}
                              style={{ color: 'var(--primary)', textDecoration: 'underline', cursor: 'pointer', fontSize: 14, flex: 1, fontWeight: 600 }}
                            >
                              {act.naam}
                            </span>
                            <button onClick={() => onVerwijder(act.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', opacity: 0.4, padding: '2px 3px', display: 'flex', flexShrink: 0, transition: 'opacity 0.1s' }} onMouseEnter={e => (e.currentTarget.style.opacity = '1')} onMouseLeave={e => (e.currentTarget.style.opacity = '0.4')}>
                              <X size={12} />
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => onNieuw(dag)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--border-dark)', fontSize: 12, padding: '2px 4px', display: 'flex', alignItems: 'center', gap: 4, opacity: 0.5, transition: 'opacity 0.15s' }}
                            onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
                            onMouseLeave={e => (e.currentTarget.style.opacity = '0.5')}
                          >
                            <Plus size={11} />
                          </button>
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {/* Toevoegen rij */}
            <tr>
              {DAGEN.map(dag => {
                if (gesloten[dag]) return <td key={dag} style={{ padding: '6px 10px', border: '1px solid var(--border)', background: 'var(--bg)' }} />
                return (
                  <td
                    key={dag}
                    style={{ padding: '6px 10px', border: '1px solid var(--border)', background: dropDoel?.dag === dag && dropDoel.rijIdx === -1 ? 'var(--primary-light)' : 'var(--bg)', transition: 'background 0.1s' }}
                    onDragOver={e => { if (gesleepteId) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } }}
                    onDragEnter={e => { if (gesleepteId) { e.preventDefault(); setDropDoel({ dag, rijIdx: -1 }) } }}
                    onDragLeave={() => setDropDoel(prev => (prev?.dag === dag && prev.rijIdx === -1 ? null : prev))}
                    onDrop={e => {
                      e.preventDefault()
                      const id = e.dataTransfer.getData('text/plain')
                      setGesleepteId(null)
                      setDropDoel(null)
                      if (id) onVerplaats(id, dag, activiteitenVan(dag).length)
                    }}
                  >
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        onClick={() => onNieuw(dag)}
                        className="btn btn-sm"
                        style={{ fontSize: 11, padding: '3px 8px', flex: 1, justifyContent: 'center' }}
                      >
                        <Plus size={11} /> Activiteit
                      </button>
                      <button
                        onClick={() => onJsonImport(dag)}
                        className="btn btn-sm"
                        style={{ fontSize: 11, padding: '3px 6px', fontFamily: 'monospace', fontWeight: 700 }}
                        title="JSON importeren"
                      >
                        JSON
                      </button>
                    </div>
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Document weergave ────────────────────────────────────────────────────────

function DocumentWeergave({ planning, weken, activiteiten, dagDatumStr, tekstGrootte, magExporteren = true, magBewerken = false, onTekstOp }: {
  planning: Planning
  weken: Week[]
  activiteiten: VakantieActiviteit[]
  dagDatumStr: (week: Week, dag: Dag) => string
  tekstGrootte: number
  magExporteren?: boolean
  magBewerken?: boolean
  onTekstOp?: (id: string, data: { naam?: string; beschrijving?: string }) => void
}) {
  const [downloadenBezig, setDownloadenBezig] = useState(false)
  const [venstBreedte, setVenstBreedte] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200)
  const [popupFoto, setPopupFoto] = useState<{ url: string; alt: string } | null>(null)
  const [bewerkTekst, setBewerkTekst] = useState<Record<string, { naam?: string; beschrijving?: string }>>({})
  const kleinScherm = venstBreedte < 700

  useEffect(() => {
    function onResize() { setVenstBreedte(window.innerWidth) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const perDag = planning.subthema_modus === 'dag'

  function activiteitenVan(weekId: string, dag: Dag) {
    return activiteiten.filter(a => a.week_id === weekId && a.dag === dag).sort((a, b) => a.volgorde - b.volgorde)
  }

  async function downloadAlleBijlagen() {
    if (!magExporteren) return
    const actIds = activiteiten.map(a => a.activiteit_id ?? a.id)
    if (actIds.length === 0) { alert('Geen activiteiten met bijlagen in deze planning.'); return }
    setDownloadenBezig(true)
    const supabase = getSupabase()

    // Haal alle bijlagen op
    const { data: bijlagen } = await supabase.from('activiteit_bijlagen').select('*').in('activiteit_id', actIds)
    if (!bijlagen || bijlagen.length === 0) { alert('Geen bijlagen gevonden in deze planning.'); setDownloadenBezig(false); return }

    // Download elk bestand apart
    for (const b of bijlagen) {
      const { data: blob } = await supabase.storage.from('activiteit-bijlagen').download(b.bestand_pad)
      if (!blob) continue
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.download = b.naam; a.click()
      URL.revokeObjectURL(url)
      await new Promise(r => setTimeout(r, 300)) // kleine pauze tussen downloads
    }
    setDownloadenBezig(false)
  }

  return (
    <div style={{ width: '100%', maxWidth: 1600, margin: '0 auto' }}>
      {/* Titel + bulk download knop */}
      <div style={{ textAlign: 'center', marginBottom: 32, padding: '24px 0' }}>
        <h1 style={{ fontFamily: 'Sora, sans-serif', fontSize: 24, fontWeight: 800, marginBottom: 6 }}>{planning.naam}</h1>
        <div style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 14 }}>{planning.vakantie} · Thema: {planning.thema} · {fmtDatum(planning.start_datum)} – {fmtDatum(planning.eind_datum)}</div>
        {magExporteren && (
          <button className="btn btn-sm" onClick={downloadAlleBijlagen} disabled={downloadenBezig}>
            <Download size={13} /> {downloadenBezig ? 'Downloaden...' : 'Alle bijlagen downloaden'}
          </button>
        )}
      </div>

      {/* Per week */}
      {weken.map(week => {
        const maxRijen = Math.max(...DAGEN.map(d => activiteitenVan(week.id, d).length), 1)
        return (
          <div key={week.id} style={{ marginBottom: 48 }}>
            {/* Week titel */}
            <h2 style={{ fontFamily: 'Sora, sans-serif', fontSize: 18, fontWeight: 700, textAlign: 'center', marginBottom: 14 }}>
              Week {week.week_nummer}{!perDag && week.naam ? ` — ${week.naam}` : ''}
            </h2>

            {/* Tabel */}
            <div style={{ overflowX: 'auto', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr>

                    {DAGEN.map(dag => (
                      <th key={dag} style={{ padding: '10px 14px', background: week.gesloten_dagen?.[dag] ? 'var(--text-muted)' : 'var(--primary)', color: '#fff', fontWeight: 700, fontSize: 13, textAlign: 'left', border: '1px solid var(--primary-dark)' }}>
                        {week.gesloten_dagen?.[dag] ? (
                          <span>{DAG_LABEL[dag]}</span>
                        ) : (
                          <a href={`#week-${week.week_nummer}-${dag}`} style={{ color: '#fff', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                            {DAG_LABEL[dag]}
                          </a>
                        )}
                        <div style={{ fontSize: 11, fontWeight: 400, opacity: 0.85 }}>{dagDatumStr(week, dag)}</div>
                        {week.gesloten_dagen?.[dag] ? (
                          <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.95, marginTop: 2 }}>Gesloten</div>
                        ) : perDag && week.dag_subthemas?.[dag] && (
                          <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.95, marginTop: 2 }}>{week.dag_subthemas[dag]}</div>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: maxRijen }).map((_, rijIdx) => (
                    <tr key={rijIdx} style={{ background: rijIdx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg)' }}>

                      {DAGEN.map(dag => {
                        const act = activiteitenVan(week.id, dag)[rijIdx]
                        return (
                          <td key={dag} style={{ padding: '8px 14px', border: '1px solid var(--border)' }}>
                            {act && (
                              <a
                                href={`#act-${act.id}`}
                                style={{ color: 'var(--primary)', textDecoration: 'underline', fontWeight: 500, textUnderlineOffset: 2 }}
                              >
                                {act.naam}
                              </a>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Detail per dag */}
            <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 24 }}>
              {DAGEN.map(dag => {
                if (week.gesloten_dagen?.[dag]) return null
                const dagActs = activiteitenVan(week.id, dag)
                if (dagActs.length === 0) return null
                return (
                  <div key={dag} id={`week-${week.week_nummer}-${dag}`}>
                    <div style={{ fontFamily: 'Sora, sans-serif', fontSize: 15, fontWeight: 700, padding: '8px 14px', background: 'var(--primary)', color: '#fff', borderRadius: '8px 8px 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>{DAG_LABEL[dag]}{perDag && week.dag_subthemas?.[dag] ? ` — ${week.dag_subthemas[dag]}` : ''}</span>
                      <span style={{ fontWeight: 400, fontSize: 13, opacity: 0.9 }}>{dagDatumStr(week, dag)}</span>
                    </div>
                    <div style={{ border: '1px solid var(--border)', borderTop: 'none', borderRadius: '0 0 8px 8px', overflow: 'hidden' }}>
                      {dagActs.map((act, i) => (
                        <div
                          key={act.id}
                          id={`act-${act.id}`}
                          style={{
                            borderBottom: i < dagActs.length - 1 ? '3px solid var(--border-dark)' : 'none',
                            background: i % 2 === 0 ? 'var(--bg-card)' : 'var(--bg)',
                            borderLeft: `4px solid ${i % 2 === 0 ? 'var(--primary)' : '#8B5CF6'}`,
                            overflow: 'hidden',
                          }}
                        >
                          <div style={{ display: 'flex', gap: 0 }}>
                            {/* Tekst links */}
                            <div style={{ flex: 1, padding: '14px 18px', minWidth: 0 }}>
                              <div style={{ marginBottom: 8 }}>
                                {magBewerken ? (
                                  <input
                                    value={bewerkTekst[act.id]?.naam ?? act.naam}
                                    onChange={e => setBewerkTekst(prev => ({ ...prev, [act.id]: { ...prev[act.id], naam: e.target.value } }))}
                                    onBlur={e => {
                                      const waarde = e.target.value
                                      setBewerkTekst(prev => { const { [act.id]: huidig, ...rest } = prev; return huidig?.beschrijving !== undefined ? { ...rest, [act.id]: { beschrijving: huidig.beschrijving } } : rest })
                                      if (waarde !== act.naam) onTekstOp?.(act.id, { naam: waarde })
                                    }}
                                    style={{ width: '100%', fontFamily: 'Sora, sans-serif', fontWeight: 700, fontSize: tekstGrootte + 3, color: 'var(--text)', background: 'transparent', border: '1px dashed var(--border)', borderRadius: 4, padding: '2px 6px' }}
                                  />
                                ) : (
                                  <span style={{ fontFamily: 'Sora, sans-serif', fontWeight: 700, fontSize: tekstGrootte + 3, color: 'var(--text)' }}>{act.naam}</span>
                                )}
                              </div>
                              {magBewerken ? (
                                <textarea
                                  value={bewerkTekst[act.id]?.beschrijving ?? act.beschrijving ?? ''}
                                  onChange={e => setBewerkTekst(prev => ({ ...prev, [act.id]: { ...prev[act.id], beschrijving: e.target.value } }))}
                                  onBlur={e => {
                                    const waarde = e.target.value
                                    setBewerkTekst(prev => { const { [act.id]: huidig, ...rest } = prev; return huidig?.naam !== undefined ? { ...rest, [act.id]: { naam: huidig.naam } } : rest })
                                    if (waarde !== (act.beschrijving ?? '')) onTekstOp?.(act.id, { beschrijving: waarde })
                                  }}
                                  rows={Math.max(2, Math.ceil((bewerkTekst[act.id]?.beschrijving ?? act.beschrijving ?? '').length / 60))}
                                  placeholder="Beschrijving..."
                                  style={{ width: '100%', fontSize: tekstGrootte, color: 'var(--text)', lineHeight: 1.75, margin: '0 0 10px 0', background: 'transparent', border: '1px dashed var(--border)', borderRadius: 4, padding: '6px 8px', fontFamily: 'inherit', resize: 'vertical' }}
                                />
                              ) : act.beschrijving && (
                                <p style={{ fontSize: tekstGrootte, color: 'var(--text)', lineHeight: 1.75, margin: '0 0 10px 0' }}>{act.beschrijving}</p>
                              )}
                              {act.benodigdheden?.length > 0 && (
                                <div style={{ marginTop: 6 }}>
                                  <div style={{ fontSize: tekstGrootte - 2, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>📦 Benodigdheden</div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                    {act.benodigdheden.map((b, bi) => (
                                      <div key={bi} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: tekstGrootte - 1 }}>
                                        <div style={{ width: 6, height: 6, borderRadius: '50%', background: i % 2 === 0 ? 'var(--primary)' : '#8B5CF6', flexShrink: 0 }} />
                                        <span style={{ color: 'var(--text)' }}>{b}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                              <div style={{ borderTop: '1px solid var(--border)', marginTop: 8, paddingTop: 10 }}>
                                <ActiviteitBijlagen activiteitId={act.activiteit_id ?? act.id} magBewerken={magBewerken} />
                              </div>
                            </div>

                            {/* Foto rechts — automatisch geschaald naar volledige foto */}
                            {act.afbeelding_pad && (() => {
                              const fotoUrl = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/activiteit-afbeeldingen/${act.afbeelding_pad}`
                              return (
                                <div style={{ flexShrink: 0, maxWidth: kleinScherm ? 140 : 260, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 10, borderLeft: '1px solid var(--border)' }}>
                                  {kleinScherm ? (
                                    <button
                                      className="btn btn-sm"
                                      onClick={() => setPopupFoto({ url: fotoUrl, alt: act.naam })}
                                      style={{ whiteSpace: 'nowrap' }}
                                    >
                                      <Eye size={13} /> Foto bekijken
                                    </button>
                                  ) : (
                                    <img
                                      src={fotoUrl}
                                      alt={act.naam}
                                      style={{ maxWidth: '100%', maxHeight: 220, width: 'auto', height: 'auto', objectFit: 'contain', display: 'block', borderRadius: 6, cursor: 'pointer' }}
                                      onClick={() => setPopupFoto({ url: fotoUrl, alt: act.naam })}
                                      onError={e => { (e.target as HTMLImageElement).parentElement!.style.display = 'none' }}
                                    />
                                  )}
                                </div>
                              )
                            })()}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}

      {/* Foto pop-up */}
      {popupFoto && (
        <div
          onClick={() => setPopupFoto(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
        >
          <button
            onClick={() => setPopupFoto(null)}
            style={{ position: 'absolute', top: 20, right: 20, background: 'rgba(255,255,255,0.15)', border: 'none', borderRadius: '50%', width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff' }}
          >
            <X size={20} />
          </button>
          <img
            src={popupFoto.url}
            alt={popupFoto.alt}
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: '90vw', maxHeight: '90vh', width: 'auto', height: 'auto', objectFit: 'contain', borderRadius: 8 }}
          />
        </div>
      )}
    </div>
  )
}

// ─── Benodigdheden ────────────────────────────────────────────────────────────

interface BenodigdheidBron {
  activiteitNaam: string
  weekNr: number
  dag: Dag
  categorie: string
}

interface BenodigdheidItem {
  naam: string
  aantal: number
  bronnen: BenodigdheidBron[]
}

function aggregeerBenodigdheden(activiteiten: VakantieActiviteit[], weken: Week[]): BenodigdheidItem[] {
  const weekMap = new Map(weken.map(w => [w.id, w]))
  const items = new Map<string, BenodigdheidItem>()

  for (const act of activiteiten) {
    const week = weekMap.get(act.week_id)
    for (const ruw of act.benodigdheden ?? []) {
      const naam = ruw.trim()
      if (!naam) continue
      const sleutel = naam.toLowerCase()
      let item = items.get(sleutel)
      if (!item) { item = { naam, aantal: 0, bronnen: [] }; items.set(sleutel, item) }
      item.aantal += 1
      item.bronnen.push({ activiteitNaam: act.naam, weekNr: week?.week_nummer ?? 0, dag: act.dag, categorie: act.categorie })
    }
  }

  return Array.from(items.values()).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'))
}

async function exportBenodigdhedenPDF(planning: Planning, items: BenodigdheidItem[], weekLabel: string) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const groen: [number, number, number] = [140, 198, 63]
  const donkerGroen: [number, number, number] = [61, 107, 26]
  const wit: [number, number, number] = [255, 255, 255]
  const zwart: [number, number, number] = [30, 30, 30]
  const grijs: [number, number, number] = [150, 150, 150]
  const marge = 16
  const breedte = 210 - marge * 2
  let y = 0

  doc.setFillColor(...groen); doc.rect(0, 0, 210, 28, 'F')
  doc.setTextColor(...wit); doc.setFontSize(15); doc.setFont('helvetica', 'bold')
  doc.text('Benodigdheden', marge, 12)
  doc.setFontSize(9); doc.setFont('helvetica', 'normal')
  doc.text(`${planning.naam} · ${planning.vakantie}`, marge, 20)
  doc.text(weekLabel, 210 - marge, 20, { align: 'right' })
  y = 40

  doc.setTextColor(...grijs); doc.setFontSize(9); doc.setFont('helvetica', 'italic')
  doc.text(`${items.length} item${items.length !== 1 ? 's' : ''}`, marge, y); y += 8

  for (const item of items) {
    if (y > 265) { doc.addPage(); y = 20 }
    doc.setDrawColor(...grijs); doc.setLineWidth(0.4)
    doc.rect(marge, y - 4, 4, 4)
    doc.setTextColor(...zwart); doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5)
    doc.text(item.naam, marge + 8, y)
    if (item.aantal > 1) {
      doc.setTextColor(...grijs); doc.setFontSize(8)
      doc.text(`(${item.aantal}×)`, marge + 8 + doc.getTextWidth(item.naam) + 4, y)
    }
    y += 5
    doc.setTextColor(...donkerGroen); doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5)
    const bronTekst = item.bronnen.map(b => `${b.activiteitNaam} (wk ${b.weekNr}, ${DAG_KORT[b.dag]})`).join(', ')
    const r = doc.splitTextToSize(bronTekst, breedte - 8)
    doc.text(r, marge + 8, y); y += r.length * 4 + 5
  }

  const n = doc.getNumberOfPages()
  for (let p = 1; p <= n; p++) {
    doc.setPage(p); doc.setFillColor(245, 247, 245); doc.rect(0, 284, 210, 13, 'F')
    doc.setFontSize(7); doc.setTextColor(...grijs)
    doc.text(`De Theepot · Benodigdheden · ${planning.naam}`, marge, 291)
    doc.text(`${p}/${n}`, 210 - marge, 291, { align: 'right' })
  }
  doc.save(`Benodigdheden_${planning.naam.replace(/\s+/g, '_')}.pdf`)
}

function BenodigdhedenLijst({ planning, weken, activiteiten }: {
  planning: Planning
  weken: Week[]
  activiteiten: VakantieActiviteit[]
}) {
  const [weekFilter, setWeekFilter] = useState<string>('alle')
  const [zoekterm, setZoekterm] = useState('')
  const [uitgeklapt, setUitgeklapt] = useState<Set<string>>(new Set())
  const [afgevinkt, setAfgevinkt] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set()
    const opgeslagen = localStorage.getItem(`theepot_benodigdheden_${planning.id}`)
    return opgeslagen ? new Set(JSON.parse(opgeslagen)) : new Set()
  })

  useEffect(() => {
    localStorage.setItem(`theepot_benodigdheden_${planning.id}`, JSON.stringify(Array.from(afgevinkt)))
  }, [afgevinkt, planning.id])

  const gefilterdeActiviteiten = weekFilter === 'alle' ? activiteiten : activiteiten.filter(a => a.week_id === weekFilter)
  const items = aggregeerBenodigdheden(gefilterdeActiviteiten, weken)
    .filter(i => i.naam.toLowerCase().includes(zoekterm.trim().toLowerCase()))

  const weekLabel = weekFilter === 'alle' ? 'Alle weken' : `Week ${weken.find(w => w.id === weekFilter)?.week_nummer ?? ''}`
  const aantalAfgevinkt = items.filter(i => afgevinkt.has(i.naam.toLowerCase())).length

  function toggleVink(naam: string) {
    setAfgevinkt(prev => {
      const nieuw = new Set(prev)
      const key = naam.toLowerCase()
      if (nieuw.has(key)) nieuw.delete(key); else nieuw.add(key)
      return nieuw
    })
  }

  function toggleUitgeklapt(naam: string) {
    setUitgeklapt(prev => {
      const nieuw = new Set(prev)
      if (nieuw.has(naam)) nieuw.delete(naam); else nieuw.add(naam)
      return nieuw
    })
  }

  return (
    <div style={{ width: '100%', maxWidth: 760, margin: '0 auto' }}>
      {/* Titel */}
      <div style={{ textAlign: 'center', marginBottom: 24, padding: '24px 0' }}>
        <h1 style={{ fontFamily: 'Sora, sans-serif', fontSize: 24, fontWeight: 800, marginBottom: 6 }}>
          <Package size={22} style={{ verticalAlign: -3, marginRight: 8 }} color="var(--primary)" />
          Benodigdheden
        </h1>
        <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>{planning.naam} · {planning.vakantie}</div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
        <select className="form-input" style={{ width: 'auto' }} value={weekFilter} onChange={e => setWeekFilter(e.target.value)}>
          <option value="alle">Alle weken</option>
          {weken.map(w => <option key={w.id} value={w.id}>Week {w.week_nummer} — {w.naam}</option>)}
        </select>
        <div style={{ position: 'relative', flex: 1, minWidth: 160 }}>
          <Search size={13} color="var(--text-muted)" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
          <input className="form-input" style={{ paddingLeft: 30 }} value={zoekterm} onChange={e => setZoekterm(e.target.value)} placeholder="Zoek item..." />
        </div>
        {items.length > 0 && (
          <button className="btn btn-sm" onClick={() => exportBenodigdhedenPDF(planning, items, weekLabel)}>
            <Download size={13} /> PDF
          </button>
        )}
        {aantalAfgevinkt > 0 && (
          <button className="btn btn-sm" onClick={() => setAfgevinkt(new Set())}>Vinkjes wissen</button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="empty-state" style={{ padding: 40 }}>
          <Package size={32} />
          <h3>Geen benodigdheden</h3>
          <p>{zoekterm ? 'Niets gevonden voor deze zoekterm.' : 'De geplande activiteiten hebben nog geen benodigdheden ingevuld.'}</p>
        </div>
      ) : (
        <>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
            {aantalAfgevinkt}/{items.length} afgevinkt · {weekLabel}
          </div>
          <div className="card" style={{ overflow: 'hidden' }}>
            {items.map((item, i) => {
              const key = item.naam.toLowerCase()
              const isAfgevinkt = afgevinkt.has(key)
              const isUitgeklapt = uitgeklapt.has(key)
              return (
                <div key={key} style={{ borderBottom: i < items.length - 1 ? '1px solid var(--border)' : 'none' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px' }}>
                    <input
                      type="checkbox"
                      checked={isAfgevinkt}
                      onChange={() => toggleVink(item.naam)}
                      style={{ width: 17, height: 17, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                    />
                    <div
                      style={{ flex: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}
                      onClick={() => toggleUitgeklapt(key)}
                    >
                      <span style={{ fontSize: 14, fontWeight: 500, color: isAfgevinkt ? 'var(--text-muted)' : 'var(--text)', textDecoration: isAfgevinkt ? 'line-through' : 'none' }}>
                        {item.naam}
                      </span>
                      {item.aantal > 1 && (
                        <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, background: 'var(--primary-xlight)', color: 'var(--primary-text)', fontWeight: 500, flexShrink: 0 }}>
                          {item.aantal}× nodig
                        </span>
                      )}
                    </div>
                    <button onClick={() => toggleUitgeklapt(key)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}>
                      {isUitgeklapt ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    </button>
                  </div>
                  {isUitgeklapt && (
                    <div style={{ padding: '0 16px 12px 45px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {item.bronnen.map((b, bi) => (
                        <div key={bi} style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          🔹 {b.activiteitNaam} <span style={{ opacity: 0.7 }}>— week {b.weekNr}, {DAG_LABEL[b.dag]} · {b.categorie}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

// ─── Modals ───────────────────────────────────────────────────────────────────

function NieuwePlanningModal({ onSave, onClose, vakanties = STANDAARD_VAKANTIES, onVakantieToevoegen, onVakantieVerwijderen }: {
  onSave: (data: Omit<Planning, 'id' | 'aangemaakt_door' | 'aangemaakt_op'>) => void
  onClose: () => void
  vakanties?: string[]
  onVakantieToevoegen?: (naam: string) => void
  onVakantieVerwijderen?: (naam: string) => void
}) {
  const [naam, setNaam] = useState('')
  const [vakantie, setVakantie] = useState(vakanties[vakanties.length - 1] ?? '')
  const [nieuwVakantieNaam, setNieuwVakantieNaam] = useState('')
  const [toonNieuw, setToonNieuw] = useState(false)
  const [thema, setThema] = useState('')
  const [startDatum, setStartDatum] = useState('')
  const [eindDatum, setEindDatum] = useState('')

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <span className="card-title">Nieuwe vakantieplanning</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="form-label">Naam planning *</label>
            <input className="form-input" value={naam} onChange={e => setNaam(e.target.value)} placeholder="Bijv. Zomervakantie 2026 — BSO De Theepot" autoFocus />
          </div>
          <div className="grid-2col" style={{ gap: 12 }}>
            <div>
              <label className="form-label">Vakantie</label>
              <select className="form-select" value={vakantie} onChange={e => {
                if (e.target.value === '__nieuw__') { setToonNieuw(true); return }
                setVakantie(e.target.value)
              }}>
                {vakanties.map(v => <option key={v} value={v}>{v}</option>)}
                <option value="__nieuw__">+ Nieuwe toevoegen...</option>
              </select>
              {toonNieuw && (
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <input className="form-input" style={{ flex: 1 }} value={nieuwVakantieNaam} onChange={e => setNieuwVakantieNaam(e.target.value)} placeholder="Bijv. Modderweekplanning" autoFocus
                    onKeyDown={e => { if (e.key === 'Enter' && nieuwVakantieNaam.trim()) { onVakantieToevoegen && onVakantieToevoegen(nieuwVakantieNaam.trim()); setVakantie(nieuwVakantieNaam.trim()); setNieuwVakantieNaam(''); setToonNieuw(false) } }} />
                  <button className="btn btn-primary btn-sm" onClick={() => { if (nieuwVakantieNaam.trim()) { onVakantieToevoegen && onVakantieToevoegen(nieuwVakantieNaam.trim()); setVakantie(nieuwVakantieNaam.trim()); setNieuwVakantieNaam(''); setToonNieuw(false) } }} disabled={!nieuwVakantieNaam.trim()}>Toevoegen</button>
                  <button className="btn btn-sm" onClick={() => setToonNieuw(false)}>✕</button>
                </div>
              )}
            </div>
            <div>
              <label className="form-label">Thema</label>
              <input className="form-input" value={thema} onChange={e => setThema(e.target.value)} placeholder="Bijv. Jungle, Ruimte..." />
            </div>
            <div>
              <label className="form-label">Startdatum</label>
              <input type="date" className="form-input" value={startDatum} onChange={e => setStartDatum(e.target.value)} />
            </div>
            <div>
              <label className="form-label">Einddatum</label>
              <input type="date" className="form-input" value={eindDatum} onChange={e => setEindDatum(e.target.value)} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn" onClick={onClose}>Annuleren</button>
            <button className="btn btn-primary" onClick={() => naam && thema && startDatum && eindDatum && onSave({ naam, vakantie, thema, start_datum: startDatum, eind_datum: eindDatum, start_datum_noord: null, eind_datum_noord: null, gepubliceerd: false, subthema_modus: 'week' })} disabled={!naam || !thema || !startDatum || !eindDatum}>
              Aanmaken
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function NieuweWeekModal({ weekNr, onSave, onClose }: { weekNr: number; onSave: (naam: string) => void; onClose: () => void }) {
  const [naam, setNaam] = useState('')
  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <span className="card-title">Week {weekNr} toevoegen</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="form-label">Naam / thema week</label>
            <input className="form-input" value={naam} onChange={e => setNaam(e.target.value)} placeholder="Bijv. Theepot Groen" autoFocus onKeyDown={e => e.key === 'Enter' && naam && onSave(naam)} />
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn" onClick={onClose}>Annuleren</button>
            <button className="btn btn-primary" onClick={() => naam && onSave(naam)} disabled={!naam}>Toevoegen</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function ActiviteitToevoegenModal({ weekId, dag, activiteit, bibliotheek, volgorde, onSave, onBewerk, onClose }: {
  weekId: string
  dag: Dag
  activiteit: VakantieActiviteit | null
  bibliotheek: BibliotheekActiviteit[]
  volgorde: number
  onSave: (data: Omit<VakantieActiviteit, 'id'>, bestand?: File | null) => void
  onBewerk: (id: string, data: Partial<VakantieActiviteit>, bestand?: File | null) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'handmatig' | 'bibliotheek'>('handmatig')
  const [naam, setNaam] = useState(activiteit?.naam ?? '')
  const [categorie, setCategorie] = useState(activiteit?.categorie ?? STANDAARD_CATEGORIEEN[0])
  const [beschrijving, setBeschrijving] = useState(activiteit?.beschrijving ?? '')
  const [benodigdhedenRaw, setBenodigdhedenRaw] = useState((activiteit?.benodigdheden ?? []).join(', '))
  const [nieuweCategorie, setNieuweCategorie] = useState('')
  const [toonNieuweCategorie, setToonNieuweCategorie] = useState(false)
  const [zoek, setZoek] = useState('')
  const [categorieen, setCategorieen] = useState<string[]>(STANDAARD_CATEGORIEEN)
  const [afbeeldingBestand, setAfbeeldingBestand] = useState<File | null>(null)
  const [afbeeldingPreview, setAfbeeldingPreview] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadFout, setUploadFout] = useState('')
  // ID van de gekoppelde bibliotheekactiviteit (voor foto upload)
  const [gekozenBibliotheekId, setGekozenBibliotheekId] = useState<string | null>(activiteit?.activiteit_id ?? null)
  // Foto zoeken via Google
  const [fotoZoekenOpen, setFotoZoekenOpen] = useState(false)
  const [fotoZoekterm, setFotoZoekterm] = useState('')
  const [fotoZoekBezig, setFotoZoekBezig] = useState(false)
  const [fotoZoekFout, setFotoZoekFout] = useState('')
  const [fotoResultaten, setFotoResultaten] = useState<{ url: string; thumbnail: string; titel: string }[]>([])
  const [fotoOphalenBezig, setFotoOphalenBezig] = useState<string | null>(null)

  // Laad bestaande afbeelding — bibliotheek heeft voorrang, anders eigen pad
  useEffect(() => {
    const id = gekozenBibliotheekId ?? activiteit?.activiteit_id
    if (id) {
      getSupabase().from('activiteiten').select('afbeelding_pad').eq('id', id).single()
        .then(({ data }) => {
          if (data?.afbeelding_pad) {
            const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/activiteit-afbeeldingen/${data.afbeelding_pad}`
            setAfbeeldingPreview(url)
          } else if (activiteit?.afbeelding_pad) {
            // Eigen foto van handmatige activiteit
            const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/activiteit-afbeeldingen/${activiteit.afbeelding_pad}`
            setAfbeeldingPreview(url)
          }
        })
    } else if (activiteit?.afbeelding_pad) {
      // Handmatige activiteit zonder bibliotheeklink
      const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/activiteit-afbeeldingen/${activiteit.afbeelding_pad}`
      setAfbeeldingPreview(url)
    }
  }, [gekozenBibliotheekId])

  function kiesAfbeelding(bestand: File) {
    setAfbeeldingBestand(bestand)
    const reader = new FileReader()
    reader.onload = e => setAfbeeldingPreview(e.target?.result as string)
    reader.readAsDataURL(bestand)
  }

  async function zoekFotos() {
    if (!fotoZoekterm.trim()) return
    setFotoZoekBezig(true)
    setFotoZoekFout('')
    setFotoResultaten([])
    try {
      const res = await fetch(`/api/afbeelding-zoeken?q=${encodeURIComponent(fotoZoekterm.trim())}`)
      const data = await res.json()
      if (!res.ok) { setFotoZoekFout(data.error || 'Zoeken mislukt.'); return }
      setFotoResultaten(data.resultaten ?? [])
      if ((data.resultaten ?? []).length === 0) setFotoZoekFout('Geen resultaten gevonden.')
    } catch {
      setFotoZoekFout('Zoeken mislukt. Controleer je internetverbinding.')
    } finally {
      setFotoZoekBezig(false)
    }
  }

  async function kiesGoogleFoto(url: string) {
    setFotoOphalenBezig(url)
    setUploadFout('')
    try {
      const res = await fetch(`/api/afbeelding-proxy?url=${encodeURIComponent(url)}`)
      if (!res.ok) { setUploadFout('Kon deze afbeelding niet ophalen. Probeer een andere.'); return }
      const blob = await res.blob()
      const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')
      const bestand = new File([blob], `google-foto.${ext}`, { type: blob.type })
      kiesAfbeelding(bestand)
      setFotoZoekenOpen(false)
    } catch {
      setUploadFout('Kon deze afbeelding niet ophalen. Probeer een andere.')
    } finally {
      setFotoOphalenBezig(null)
    }
  }

  useEffect(() => {
    getSupabase().from('vakantie_categorieen').select('naam').order('naam').then(({ data }) => {
      if (data && data.length > 0) {
        setCategorieen(data.map((r: { naam: string }) => r.naam))
      }
    })
  }, [])

  async function voegCategorieToe() {
    if (!nieuweCategorie.trim()) return
    const naam = nieuweCategorie.trim()
    await getSupabase().from('vakantie_categorieen').insert({ naam }).then(() => {
      setCategorieen(prev => [...prev, naam].sort())
      setCategorie(naam)
      setNieuweCategorie('')
      setToonNieuweCategorie(false)
    })
  }

  const gefilterd = bibliotheek.filter(a =>
    !zoek || a.naam.toLowerCase().includes(zoek.toLowerCase()) || a.categorie.toLowerCase().includes(zoek.toLowerCase())
  )

  async function handleSave() {
    if (!naam.trim()) return
    setUploading(true)
    setUploadFout('')

    const actId = gekozenBibliotheekId ?? activiteit?.activiteit_id ?? null
    const benodigdheden = benodigdhedenRaw.split(',').map(s => s.trim()).filter(Boolean)
    const data = {
      week_id: weekId, dag, volgorde, categorie,
      naam: naam.trim(),
      beschrijving: beschrijving.trim() || null,
      benodigdheden,
      activiteit_id: actId,
    }

    if (activiteit) onBewerk(activiteit.id, data, afbeeldingBestand)
    else onSave(data, afbeeldingBestand)
    setUploading(false)
  }

  function kiesUitBibliotheek(a: BibliotheekActiviteit) {
    setNaam(a.naam)
    setCategorie(a.categorie)
    if (a.beschrijving) setBeschrijving(a.beschrijving)
    if (a.materialen?.length > 0) setBenodigdhedenRaw(a.materialen.join(', '))
    setGekozenBibliotheekId(a.id) // sla het ID op voor foto-koppeling
    setTab('handmatig')
  }

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <span className="card-title">{activiteit ? 'Activiteit bewerken' : `Activiteit toevoegen — ${DAG_LABEL[dag]}`}</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
          {(['handmatig', 'bibliotheek'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontSize: 13, fontWeight: tab === t ? 600 : 400, color: tab === t ? 'var(--primary)' : 'var(--text-muted)', borderBottom: tab === t ? '2px solid var(--primary)' : '2px solid transparent', transition: 'all 0.12s' }}>
              {t === 'handmatig' ? '✏️ Handmatig' : '📚 Uit bibliotheek'}
            </button>
          ))}
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {tab === 'handmatig' ? (
            <>
              <div>
                <label className="form-label">Naam activiteit *</label>
                <input className="form-input" value={naam} onChange={e => setNaam(e.target.value)} placeholder="Naam van de activiteit" autoFocus />
              </div>
              <div>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>Categorie</span>
                  <button type="button" onClick={() => setToonNieuweCategorie(!toonNieuweCategorie)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: 'var(--primary)', fontWeight: 500 }}>
                    + Nieuwe categorie
                  </button>
                </label>
                {toonNieuweCategorie ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input className="form-input" value={nieuweCategorie} onChange={e => setNieuweCategorie(e.target.value)} placeholder="Naam nieuwe categorie" onKeyDown={e => e.key === 'Enter' && voegCategorieToe()} autoFocus />
                    <button className="btn btn-primary" onClick={voegCategorieToe} disabled={!nieuweCategorie.trim()} style={{ whiteSpace: 'nowrap' }}>Toevoegen</button>
                    <button className="btn" onClick={() => setToonNieuweCategorie(false)}>✕</button>
                  </div>
                ) : (
                  <select className="form-select" value={categorie} onChange={e => setCategorie(e.target.value)}>
                    {categorieen.map(c => <option key={c} value={c}>{c}</option>)}
                    {!categorieen.includes(categorie) && categorie && <option value={categorie}>{categorie}</option>}
                  </select>
                )}
              </div>
              <div>
                <label className="form-label">Benodigdheden (kommagescheiden)</label>
                <input className="form-input" value={benodigdhedenRaw} onChange={e => setBenodigdhedenRaw(e.target.value)} placeholder="Bijv. Schaar, lijm, gekleurd papier, verf" />
                {benodigdhedenRaw && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                    {benodigdhedenRaw.split(',').map(s => s.trim()).filter(Boolean).map((b, i) => (
                      <span key={i} style={{ padding: '2px 9px', borderRadius: 20, background: 'var(--primary-light)', color: 'var(--primary-text)', fontSize: 11, fontWeight: 500 }}>{b}</span>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="form-label">Beschrijving (optioneel)</label>
                <textarea className="form-textarea" value={beschrijving} onChange={e => setBeschrijving(e.target.value)} placeholder="Korte omschrijving van de activiteit..." style={{ minHeight: 70 }} />
              </div>
              <div>
                <label className="form-label">Voorbeeldafbeelding (optioneel)</label>
                {afbeeldingPreview ? (
                  <div style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
                    <img src={afbeeldingPreview} alt="Preview" style={{ width: '100%', maxHeight: 160, objectFit: 'cover', display: 'block' }} />
                    <div style={{ position: 'absolute', top: 6, right: 6, display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-sm" style={{ background: 'rgba(0,0,0,0.6)', color: '#fff', border: 'none' }} onClick={() => setFotoZoekenOpen(o => !o)}>
                        <Search size={13} /> Zoeken
                      </button>
                      <label style={{ cursor: 'pointer' }}>
                        <div className="btn btn-sm" style={{ background: 'rgba(0,0,0,0.6)', color: '#fff', border: 'none' }}>Wijzigen</div>
                        <input type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }} onChange={e => e.target.files?.[0] && kiesAfbeelding(e.target.files[0])} />
                      </label>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <label style={{ cursor: 'pointer', display: 'block', flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderRadius: 9, border: '2px dashed var(--border-dark)', background: 'var(--bg)' }}
                        onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
                        onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border-dark)')}
                      >
                        <Upload size={16} color="var(--text-muted)" style={{ opacity: 0.6, flexShrink: 0 }} />
                        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Upload een foto</span>
                      </div>
                      <input type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }} onChange={e => e.target.files?.[0] && kiesAfbeelding(e.target.files[0])} />
                    </label>
                    <button
                      type="button"
                      onClick={() => { setFotoZoekenOpen(o => !o); if (!fotoZoekterm) setFotoZoekterm(naam) }}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderRadius: 9, border: `2px dashed ${fotoZoekenOpen ? 'var(--primary)' : 'var(--border-dark)'}`, background: 'var(--bg)', cursor: 'pointer', flex: 1 }}
                    >
                      <Search size={16} color="var(--text-muted)" style={{ opacity: 0.6, flexShrink: 0 }} />
                      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Zoek foto op Google</span>
                    </button>
                  </div>
                )}

                {fotoZoekenOpen && (
                  <div style={{ marginTop: 8, padding: 10, borderRadius: 9, border: '1px solid var(--border)', background: 'var(--bg)' }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="form-input"
                        style={{ flex: 1 }}
                        value={fotoZoekterm}
                        onChange={e => setFotoZoekterm(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && zoekFotos()}
                        placeholder="Zoekterm, bijv. 'vlinders knutselen'"
                        autoFocus
                      />
                      <button className="btn btn-sm" onClick={zoekFotos} disabled={!fotoZoekterm.trim() || fotoZoekBezig}>
                        {fotoZoekBezig ? 'Zoeken...' : <><Search size={13} /> Zoek</>}
                      </button>
                    </div>
                    {fotoZoekFout && (
                      <div style={{ marginTop: 8, fontSize: 12, color: '#DC2626' }}>{fotoZoekFout}</div>
                    )}
                    {fotoResultaten.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(80px, 1fr))', gap: 6, marginTop: 10, maxHeight: 220, overflowY: 'auto' }}>
                        {fotoResultaten.map((r, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => kiesGoogleFoto(r.url)}
                            disabled={fotoOphalenBezig !== null}
                            title={r.titel}
                            style={{ position: 'relative', padding: 0, border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden', cursor: 'pointer', aspectRatio: '1', background: 'var(--bg-card)' }}
                            onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
                            onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}
                          >
                            <img src={r.thumbnail} alt={r.titel} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: fotoOphalenBezig === r.url ? 0.4 : 1 }} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {uploadFout && (
                  <div style={{ marginTop: 6, fontSize: 12, color: '#DC2626', background: '#FEF2F2', padding: '6px 10px', borderRadius: 7 }}>{uploadFout}</div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn" onClick={onClose}>Annuleren</button>
                <button className="btn btn-primary" onClick={handleSave} disabled={!naam.trim() || uploading}>
                  {uploading ? 'Opslaan...' : activiteit ? 'Opslaan' : 'Toevoegen'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="search-bar" style={{ maxWidth: '100%' }}>
                <BookOpen size={14} color="var(--text-muted)" />
                <input placeholder="Zoek op naam of categorie..." value={zoek} onChange={e => setZoek(e.target.value)} style={{ flex: 1 }} />
              </div>
              <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
                {gefilterd.length === 0 && <p style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', padding: 20 }}>Geen activiteiten gevonden.</p>}
                {gefilterd.map(a => (
                  <div key={a.id} onClick={() => kiesUitBibliotheek(a)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', cursor: 'pointer', background: 'var(--bg)', transition: 'border-color 0.12s' }} onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--primary)')} onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 500, fontSize: 13 }}>{a.naam}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', gap: 8, marginTop: 2 }}>
                        <span>{a.categorie}</span>
                        {a.thema && <span>· {a.thema}</span>}
                        <span>· {a.tijdsduur} min</span>
                      </div>
                    </div>
                    <ChevronRight size={14} color="var(--text-muted)" />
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

function JsonDagImportModal({ dag, onImport, onClose }: { dag: Dag; onImport: (json: string) => void; onClose: () => void }) {
  const [json, setJson] = useState('')
  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 500 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <span className="card-title">JSON importeren — {DAG_LABEL[dag]}</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            Plak een JSON array met activiteiten voor {DAG_LABEL[dag]}. Verwacht formaat:
          </p>
          <div style={{ background: 'var(--bg)', borderRadius: 8, padding: 12, fontFamily: 'monospace', fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {`[{ "naam": "Activiteitnaam", "categorie": "Knutsel", "beschrijving": "..." }]`}
          </div>
          <textarea className="form-textarea" style={{ minHeight: 140, fontFamily: 'monospace', fontSize: 12 }} value={json} onChange={e => setJson(e.target.value)} placeholder='[{ "naam": "...", "categorie": "..." }]' />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn" onClick={onClose}>Annuleren</button>
            <button className="btn btn-primary" onClick={() => onImport(json)} disabled={!json.trim()}>Importeren</button>
          </div>
        </div>
      </div>
    </div>
  )
}



// ─── Thema Bewerken Modal ─────────────────────────────────────────────────────

function InstellingenModal({ planning, onSave, onClose, vakanties, onVakantieToevoegen, onToevoegenAanBeheer }: {
  planning: Planning
  onSave: (thema: string, vakantie: string, startNoord: string | null, eindNoord: string | null, subthemaModus: SubthemaModus) => void
  onClose: () => void
  vakanties: string[]
  onVakantieToevoegen: (naam: string) => void
  onToevoegenAanBeheer: () => Promise<{ toegevoegd: number; overgeslagen: number }>
}) {
  const [thema, setThema] = useState(planning.thema)
  const [vakantie, setVakantie] = useState(planning.vakantie)
  const [startNoord, setStartNoord] = useState(planning.start_datum_noord ?? '')
  const [eindNoord, setEindNoord] = useState(planning.eind_datum_noord ?? '')
  const [nieuwVakantieNaam, setNieuwVakantieNaam] = useState('')
  const [toonNieuw, setToonNieuw] = useState(false)
  const [subthemaModus, setSubthemaModus] = useState<SubthemaModus>(planning.subthema_modus ?? 'week')
  const [beheerBusy, setBeheerBusy] = useState(false)
  const [beheerResultaat, setBeheerResultaat] = useState<string | null>(null)

  async function klikToevoegenAanBeheer() {
    setBeheerBusy(true)
    setBeheerResultaat(null)
    const { toegevoegd, overgeslagen } = await onToevoegenAanBeheer()
    setBeheerResultaat(
      toegevoegd > 0
        ? `${toegevoegd} activiteit(en) toegevoegd${overgeslagen > 0 ? ` (${overgeslagen} stonden er al in)` : ''}.`
        : 'Alle activiteiten stonden al in activiteitenbeheer.'
    )
    setBeheerBusy(false)
  }

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
        <div className="card-header">
          <span className="card-title">⚙️ Instellingen planning</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* Sectie 1: Vakantie & thema */}
          <div style={{ background: 'var(--bg)', border: '1px solid var(--border-dark)', borderRadius: 10, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
              🎨 Vakantie & thema
            </div>
            <div>
              <label className="form-label">Type vakantie</label>
              <select className="form-select" value={vakantie} onChange={e => {
                if (e.target.value === '__nieuw__') { setToonNieuw(true); return }
                setVakantie(e.target.value)
              }}>
                {vakanties.map(v => <option key={v} value={v}>{v}</option>)}
                <option value="__nieuw__">+ Nieuwe toevoegen...</option>
              </select>
              {toonNieuw && (
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <input className="form-input" style={{ flex: 1 }} value={nieuwVakantieNaam} onChange={e => setNieuwVakantieNaam(e.target.value)} placeholder="Bijv. Modderweekplanning" autoFocus
                    onKeyDown={e => { if (e.key === 'Enter' && nieuwVakantieNaam.trim()) { onVakantieToevoegen(nieuwVakantieNaam.trim()); setVakantie(nieuwVakantieNaam.trim()); setNieuwVakantieNaam(''); setToonNieuw(false) } }} />
                  <button className="btn btn-primary btn-sm" onClick={() => { if (nieuwVakantieNaam.trim()) { onVakantieToevoegen(nieuwVakantieNaam.trim()); setVakantie(nieuwVakantieNaam.trim()); setNieuwVakantieNaam(''); setToonNieuw(false) } }} disabled={!nieuwVakantieNaam.trim()}>Toevoegen</button>
                  <button className="btn btn-sm" onClick={() => setToonNieuw(false)}>✕</button>
                </div>
              )}
            </div>
            <div>
              <label className="form-label">Thema</label>
              <input className="form-input" value={thema} onChange={e => setThema(e.target.value)} placeholder="Bijv. Jungle, Ruimte, Natuur..." autoFocus />
            </div>
            <div>
              <label className="form-label">Subthema&apos;s invullen per</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: subthemaModus === 'week' ? 'var(--primary-text)' : 'var(--text-muted)' }}>Week</span>
                <button
                  type="button"
                  onClick={() => setSubthemaModus(m => m === 'week' ? 'dag' : 'week')}
                  style={{
                    position: 'relative', width: 42, height: 24, borderRadius: 999, border: 'none', cursor: 'pointer',
                    background: 'var(--primary)', flexShrink: 0, padding: 0, transition: 'background 0.15s',
                  }}
                  role="switch"
                  aria-checked={subthemaModus === 'dag'}
                  aria-label="Subthema per dag of per week"
                >
                  <span style={{
                    position: 'absolute', top: 3, left: subthemaModus === 'dag' ? 21 : 3,
                    width: 18, height: 18, borderRadius: '50%', background: '#fff',
                    transition: 'left 0.15s', boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                  }} />
                </button>
                <span style={{ fontSize: 12, fontWeight: 600, color: subthemaModus === 'dag' ? 'var(--primary-text)' : 'var(--text-muted)' }}>Dag</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                {subthemaModus === 'week'
                  ? 'Eén subthema per week, geldt voor alle dagen.'
                  : 'Een eigen subthema per dag, per week.'}
              </div>
            </div>
          </div>

          {/* Sectie 2: Regio Midden */}
          <div style={{ background: 'var(--bg)', border: '1px solid var(--border-dark)', borderRadius: 10, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
              📍 Lisse / Hillegom (Midden)
            </div>
            <div className="grid-2col" style={{ gap: 8 }}>
              <div>
                <label className="form-label">Startdatum</label>
                <div style={{ fontSize: 13, color: 'var(--text)', padding: '7px 10px', background: 'var(--bg-card)', borderRadius: 8, border: '1px solid var(--border)' }}>
                  {planning.start_datum ? new Date(planning.start_datum).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}
                </div>
              </div>
              <div>
                <label className="form-label">Einddatum</label>
                <div style={{ fontSize: 13, color: 'var(--text)', padding: '7px 10px', background: 'var(--bg-card)', borderRadius: 8, border: '1px solid var(--border)' }}>
                  {planning.eind_datum ? new Date(planning.eind_datum).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}
                </div>
              </div>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Datums zijn ingesteld bij het aanmaken van de planning.</div>
          </div>

          {/* Sectie 3: Regio Noord */}
          <div style={{ background: 'var(--bg)', border: '1px solid var(--border-dark)', borderRadius: 10, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
              📍 Lisserbroek (Noord)
              <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-muted)' }}>— optioneel, vul in als de vakantie op een andere week valt</span>
            </div>
            <div className="grid-2col" style={{ gap: 8 }}>
              <div><label className="form-label">Startdatum Noord</label><input type="date" className="form-input" value={startNoord} onChange={e => setStartNoord(e.target.value)} /></div>
              <div><label className="form-label">Einddatum Noord</label><input type="date" className="form-input" value={eindNoord} onChange={e => setEindNoord(e.target.value)} /></div>
            </div>
            {startNoord && <div style={{ fontSize: 11, color: 'var(--primary-text)', background: 'var(--primary-xlight)', padding: '6px 10px', borderRadius: 7 }}>✓ Regio-wisselaar wordt zichtbaar in de planning</div>}
          </div>

          {/* Sectie 4: Activiteitenbeheer */}
          <div style={{ background: 'var(--bg)', border: '1px solid var(--border-dark)', borderRadius: 10, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
              📚 Activiteitenbeheer
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Voeg de activiteiten uit deze planning toe aan het centrale activiteitenbeheer. Activiteiten die er al in staan worden automatisch overgeslagen.
            </div>
            <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} disabled={beheerBusy} onClick={klikToevoegenAanBeheer}>
              <BookOpen size={13} /> {beheerBusy ? 'Bezig...' : 'Toevoegen aan activiteitenbeheer'}
            </button>
            {beheerResultaat && <div style={{ fontSize: 11, color: 'var(--primary-text)', background: 'var(--primary-xlight)', padding: '6px 10px', borderRadius: 7 }}>✓ {beheerResultaat}</div>}
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn" onClick={onClose}>Annuleren</button>
            <button className="btn btn-primary" onClick={() => thema.trim() && onSave(thema.trim(), vakantie, startNoord || null, eindNoord || null, subthemaModus)} disabled={!thema.trim()}>
              Opslaan
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
