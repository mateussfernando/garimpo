'use client'

// Página Calendário (02/12): os períodos de promoção do ano (src/config/eventos.ts), quanto falta para o próximo e o
// que o Garimpo viu em cada um. Os dias desses períodos ficam marcados no histórico de cada produto, e a nota compara
// o preço com a mediana fora deles.
import { useEffect, useState } from 'react'
import type { CalendarioDTO, EventoDTO } from '@/lib/calendario'
import { AppHeader, Badge, PageTitle, useStatus } from './shell'

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
const semana = (d: string) =>
  new Date(`${d}T12:00:00Z`)
    .toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' })
    .replace('.', '')
const num = (x: number) => x.toLocaleString('pt-BR')
const quando = (n: number) => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`)

function Agora({ c }: { c: CalendarioDTO }) {
  const alvo = c.agora ?? c.proximo
  return (
    <section
      aria-label="Agora"
      className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-card-line bg-surface p-5"
    >
      <div className="flex flex-col gap-1">
        <span className="text-[11px] uppercase tracking-[0.06em] text-label">
          Agora
        </span>
        {c.agora ? (
          <p className="text-lg font-semibold">
            {c.agora.nome}{' '}
            <span className="font-normal text-muted">
              de {dm(c.agora.inicio)} a {dm(c.agora.fim)}
            </span>
          </p>
        ) : (
          <p className="text-lg font-semibold">Fora de promoção</p>
        )}
        {c.agora && c.proximo && (
          <p className="text-sm text-ink-2">
            Depois: {c.proximo.nome}, de {dm(c.proximo.inicio)} a{' '}
            {dm(c.proximo.fim)}
          </p>
        )}
        {!c.agora && c.proximo && (
          <p className="text-sm text-ink-2">
            Próxima: {c.proximo.nome}, de {dm(c.proximo.inicio)} a{' '}
            {dm(c.proximo.fim)}
          </p>
        )}
      </div>
      {alvo?.dias != null && (
        <div className="flex flex-col items-end gap-0.5">
          <span className="font-mono text-[26px] font-semibold tracking-tight text-num tnum">
            {alvo.dias}
          </span>
          <span className="text-[13px] text-muted">
            {c.agora
              ? alvo.dias === 0
                ? 'acaba hoje'
                : `${alvo.dias === 1 ? 'dia' : 'dias'} para acabar`
              : `${alvo.dias === 1 ? 'dia' : 'dias'} para ${alvo.nome}`}
          </span>
        </div>
      )}
    </section>
  )
}

function Estado({ e }: { e: EventoDTO }) {
  if (e.estado === 'agora') return <Badge tone="good">Agora</Badge>
  if (e.estado === 'vem') return <Badge tone="neutral">{quando(e.dias ?? 0)}</Badge>
  return <span className="text-[13px] text-muted">Passou</span>
}

function Visto({ e }: { e: EventoDTO }) {
  if (e.visto)
    return (
      <span className="text-[13px] text-ink-2">
        <span className="font-mono tnum">{num(e.visto.ofertas)}</span> ofertas ·{' '}
        <span className="font-mono tnum">{num(e.visto.precos)}</span> preços
        conferidos
      </span>
    )
  return (
    <span className="text-[13px] text-muted">
      {e.estado === 'vem' ? '—' : 'antes do Garimpo'}
    </span>
  )
}

const colunas = 'sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.6fr)]'

function Ano({ ano, eventos }: CalendarioDTO['anos'][number]) {
  return (
    <section aria-labelledby={`ano-${ano}`} className="flex flex-col gap-2">
      <h2 id={`ano-${ano}`} className="text-[15px] font-semibold">
        {ano}
      </h2>
      <div
        role="table"
        aria-labelledby={`ano-${ano}`}
        className="overflow-hidden rounded-2xl border border-card-line bg-surface"
      >
        <div
          role="row"
          className={`hidden gap-3 border-b border-line px-4 py-2.5 text-[11px] uppercase tracking-[0.06em] text-label sm:grid ${colunas}`}
        >
          <span role="columnheader">Evento</span>
          <span role="columnheader">Período</span>
          <span role="columnheader">Quando</span>
          <span role="columnheader">O que o Garimpo viu</span>
        </div>
        {eventos.map((e) => (
          <div
            key={`${e.slug}:${e.inicio}`}
            role="row"
            className={`grid grid-cols-2 items-center gap-x-3 gap-y-1.5 border-b border-line px-4 py-3 last:border-b-0 sm:gap-y-0 ${colunas} ${e.estado === 'agora' ? 'bg-active' : ''}`}
          >
            <span role="cell" className="col-span-2 flex flex-col gap-0.5 sm:col-span-1">
              <span className="font-medium">{e.nome}</span>
              <span className="text-xs text-muted">{e.foco}</span>
            </span>
            <span role="cell" className="text-[13px] text-ink-2">
              <span className="font-mono tnum">
                {dm(e.inicio)} a {dm(e.fim)}
              </span>{' '}
              <span className="text-label">
                ({semana(e.inicio)} a {semana(e.fim)})
              </span>
            </span>
            <span role="cell">
              <Estado e={e} />
            </span>
            <span role="cell">
              <Visto e={e} />
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

export function Calendario() {
  const [c, setC] = useState<CalendarioDTO | null>(null)
  const [erro, setErro] = useState(false)
  const { status, live } = useStatus()
  useEffect(() => {
    let vivo = true
    fetch('/api/calendario', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: CalendarioDTO) => vivo && setC(d))
      .catch(() => vivo && setErro(true))
    return () => {
      vivo = false
    }
  }, [])

  return (
    <>
      <AppHeader active="calendario" status={status} live={live} />
      <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 pb-8 pt-7 sm:px-8">
        <PageTitle title="Calendário de promoções">
          Os períodos em que as lojas baixam os preços. Os dias deles ficam
          marcados no histórico de cada produto, e a nota compara o preço com a
          mediana fora deles: a Black Friday não baixa o &quot;normal&quot; do
          resto do ano.
        </PageTitle>
        {c ? (
          <>
            <Agora c={c} />
            {c.anos.map((a) => (
              <Ano key={a.ano} {...a} />
            ))}
            <section
              aria-labelledby="aproveitar"
              className="flex flex-col gap-2 rounded-2xl border border-card-line bg-surface p-5"
            >
              <h2 id="aproveitar" className="text-[15px] font-semibold">
                Como aproveitar ao longo do ano
              </h2>
              <ul className="flex flex-col gap-1.5 text-sm text-ink-2">
                <li>
                  <span className="font-medium text-ink">Eletrônicos e tecnologia:</span>{' '}
                  Black Friday, Cyber Monday, 11.11 e Prime Day costumam
                  concentrar os maiores cortes de preço e cupons.
                </li>
                <li>
                  <span className="font-medium text-ink">Eletrodomésticos e casa:</span>{' '}
                  Liquidações de Janeiro, Semana do Consumidor e Black Friday
                  têm boas parcelas sem juros e frete reduzido.
                </li>
                <li>
                  <span className="font-medium text-ink">Itens de menor valor e acessórios:</span>{' '}
                  as datas duplas (9.9, 10.10, 11.11) costumam trazer cupons
                  agressivos e frete grátis nos aplicativos.
                </li>
              </ul>
            </section>
            <p className="max-w-3xl text-xs text-muted">
              Horário de Brasília. Cada período pega um dia antes e um depois do
              dia oficial, porque as lojas começam e terminam em horas
              diferentes; a Black Friday vai da semana anterior até o dia
              seguinte à Cyber Monday. O Prime Day de 2027 entra quando a Amazon
              anunciar.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">
            {erro ? 'Não deu para carregar o calendário.' : 'Carregando…'}
          </p>
        )}
      </main>
    </>
  )
}
