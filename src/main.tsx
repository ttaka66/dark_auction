import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import QRCode from 'qrcode'
import { config } from './config'
import type { Action, Phase, View } from './game'
import './style.css'

const phases: Record<Phase, string> = {
  lobby: 'ロビー', reveal: '出品公開', appraisal: '秘密の鑑定', negotiate: '交渉', bid: '秘密入札', result: '落札結果', finished: '最終結果',
}
const instructions: Partial<Record<Phase, string>> = {
  reveal: '出品されたアイテムを確認してください。',
  appraisal: 'この鑑定情報はあなただけに公開されています。',
  negotiate: '会話や通話で鑑定情報を交換しましょう。情報をどう伝えるかは自由です。',
  bid: '確定した金額は結果発表まで公開されません。',
}
const number = (n: number) => n.toLocaleString('ja-JP')
const signed = (n: number) => (n > 0 ? '+' : '') + number(n)
const url = new URL(window.location.href)
const initialCode = (url.searchParams.get('room') ?? '').toUpperCase()
const isSpectator = url.searchParams.has('watch')
const sessionKey = (code: string) => 'dark-auction:' + code

function LotImage({ image, name }: { image: string; name: string }) {
  const category = image.split('#')[1] ?? 'watch'
  return <div className={'lot-image art-' + category} role="img" aria-label={name} />
}

function Rules({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onCancel={close} className="rules">
    <div className="eyebrow"><span>◆</span> DARK AUCTION</div>
    <h2>遊び方</h2>
    <ol>
      <li>4〜50人でルームに集まり、全員が準備完了したら作成者が開始します。</li>
      <li>手持ちは{number(config.initialCash)}コイン（100万円相当）。各ラウンドで自分だけの鑑定範囲を手がかりに、会話や通話で交渉します。</li>
      <li>{number(config.bidStep)}コイン単位で秘密入札します。0コインは辞退です。最高額で落札し、同額の場合は抽選します。</li>
      <li>全10ラウンド終了時に、所持金と獲得アイテムの評価額を合わせた総資産で順位を決めます。</li>
    </ol>
    <button className="gold-button" onClick={close}>閉じる</button>
  </dialog>
}

function App() {
  const [rules, setRules] = useState(false)
  const [name, setName] = useState('')
  const [code, setCode] = useState(initialCode)
  const [room, setRoom] = useState(initialCode && (isSpectator || localStorage.getItem(sessionKey(initialCode))) ? initialCode : '')
  const [token, setToken] = useState(() => isSpectator ? '' : localStorage.getItem(sessionKey(initialCode)) ?? '')
  const [data, setData] = useState<View | null>(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [table, setTable] = useState(0)
  const [reconnect, setReconnect] = useState(0)
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const [mode, setMode] = useState(initialCode ? 'join' : 'create')
  const invite = new URL('/', location.href)
  if (room) invite.searchParams.set('room', room)

  useEffect(() => {
    if (!room) return
    let cancelled = false
    let retry: ReturnType<typeof setTimeout>
    let socket: WebSocket
    let attempts = 0
    function connect() {
      const endpoint = new URL('/api/rooms/' + room + '/socket', location.href)
      endpoint.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      endpoint.searchParams.set('table', String(table))
      socket = new WebSocket(endpoint, token ? ['dark-auction', 'token.' + token] : ['dark-auction'])
      socket.onmessage = event => {
        if (cancelled) return
        attempts = 0
        setConnected(true)
        setError('')
        setData(JSON.parse(event.data) as View)
      }
      socket.onclose = event => {
        if (cancelled) return
        setConnected(false)
        if (event.code === 4004 || ++attempts >= 4) {
          setError('ルームに接続できませんでした。コードや接続状況をご確認ください。')
          return
        }
        retry = setTimeout(connect, 500 * 2 ** attempts)
      }
    }
    connect()
    return () => { cancelled = true; clearTimeout(retry); socket.close(); setConnected(false) }
  }, [room, token, table, reconnect])

  useEffect(() => {
    if (!room || data?.phase !== 'lobby') return
    let active = true
    QRCode.toDataURL(invite.href, { width: 168, margin: 2 }).then(result => {
      if (active) setQr(result)
    }).catch(() => {})
    return () => { active = false }
  }, [room, data?.phase, invite.href])

  async function send(path: string, body: object) {
    setPending(true)
    setError('')
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: JSON.stringify(body),
      })
      const result = await response.json<{ error?: string; code?: string; token?: string }>()
      if (!response.ok) throw new Error(result.error ?? '操作に失敗しました。')
      return result
    } catch (e) {
      setError(e instanceof Error ? e.message : '通信に失敗しました。')
    } finally {
      setPending(false)
    }
  }

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = await send(mode === 'create' ? '/api/rooms' : '/api/rooms/' + code + '/join', { name })
    if (!result?.code || !result.token) return
    localStorage.setItem(sessionKey(result.code), result.token)
    history.replaceState(null, '', '/?room=' + result.code)
    setToken(result.token)
    setRoom(result.code)
  }

  function action(body: Action) {
    return send('/api/rooms/' + room + '/action', body)
  }

  return <div className="site">
    <header className="masthead">
      <a className="brand" href="/" aria-label="DARK AUCTION ホーム"><span className="brand-mark">◆</span> DARK AUCTION</a>
      <button className="text-button" onClick={() => setRules(true)}>ルールを見る <span aria-hidden="true">↗</span></button>
    </header>
    {!room ? <main className="landing">
      <section className="hero">
        <div className="hero-art" />
        <div className="hero-copy">
          <p className="eyebrow"><span>◆</span> 闇オークション</p>
          <h1>DARK<br /><em>AUCTION</em></h1>
          <p className="hero-description">誰も知らない本当の価値。<br />あなただけの鑑定書を手に、入札へ。</p>
        </div>
        <div className="lot-label">写真はイメージです</div>
      </section>
      <section className="entry">
        <div className="entry-heading">
          <h2>オークションに参加</h2>
          <p>4〜50人でプレイ。アカウント登録は不要です。</p>
        </div>
        <div className="tabs" role="group" aria-label="参加方法">
          <button aria-pressed={mode === 'create'} onClick={() => { setMode('create'); setError('') }}>ルームを作成</button>
          <button aria-pressed={mode === 'join'} onClick={() => { setMode('join'); setError('') }}>コードで参加</button>
        </div>
        <form onSubmit={enter}>
          {mode === 'join' && <label>ルームコード<input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="例：A7K2MX" pattern="[2-9A-HJ-NP-Z]{6}" maxLength={6} required /></label>}
          <label>ニックネーム<input value={name} onChange={e => setName(e.target.value)} placeholder="名前を入力" maxLength={20} required /></label>
          <button className="gold-button cta" disabled={pending}>{mode === 'create' ? 'ルームを作成する' : 'ルームに参加する'} <span aria-hidden="true">→</span></button>
        </form>
        {error && <p role="alert" className="error">{error}</p>}
        {mode === 'join' && /^[2-9A-HJ-NP-Z]{6}$/.test(code) && <a className="text-button watch-link" href={'/?room=' + code + '&watch=1'}>観戦する ↗</a>}
      </section>
    </main> : <main className="room">
      <div className="room-top">
        <span className="eyebrow"><span>◆</span> ROOM {room}</span>
        <span className={connected ? 'online' : 'offline'}>{connected ? '● 接続中' : '○ 再接続中'}</span>
      </div>
      {error && <div role="alert" className="error">{error} {!connected && <button className="text-button" onClick={() => { setError(''); setReconnect(n => n + 1) }}>再試行</button>}</div>}
      {!data && <section className="panel"><h2>ルームに接続しています</h2><a href="/">ホームに戻る</a></section>}
      {data?.phase === 'lobby' && <section className="lobby-grid">
        <div className="panel">
          <p className="eyebrow">LOBBY</p><h1>待機ロビー</h1>
          <p>全員の準備ができたら、ルーム作成者がゲームを開始できます。</p>
          <div className="room-code">{room}</div>
          <div className="invite">
            {qr && <img src={qr} alt="参加リンクのQRコード" width="118" height="118" />}
            <div><a href={invite.href}>参加リンク</a><button className="secondary" onClick={async () => {
              try { await navigator.clipboard.writeText(invite.href); setCopied(true) } catch { setCopied(false) }
            }}>{copied ? 'コピー済み' : 'リンクをコピー'}</button>
            <a href={invite.href + '&watch=1'} target="_blank" rel="noreferrer">観戦画面 ↗</a></div>
          </div>
        </div>
        <div className="panel">
          <h2>参加者 <small>{data.ranking.length} / {config.maxPlayers}</small></h2>
          <ul className="players">{data.ranking.map(p => <li key={p.id}><span>{p.name}{p.id === data.host ? ' ♛' : ''}{p.id === data.you ? '（あなた）' : ''}</span><span className={p.ready ? 'gain' : 'muted'}>{p.ready ? '準備完了' : '準備中'}</span></li>)}</ul>
          {data.you && <button className="secondary" disabled={!connected || pending} onClick={() => action({ type: 'ready', ready: !data.ranking.find(p => p.id === data.you)?.ready })}>{data.ranking.find(p => p.id === data.you)?.ready ? '準備を取り消す' : '準備完了'}</button>}
          {data.you === data.host && <button className="gold-button" disabled={!connected || pending || data.ranking.length < config.minPlayers || !data.ranking.every(p => p.ready)} onClick={() => action({ type: 'start' })}>ゲームを開始</button>}
        </div>
      </section>}
      {data && data.phase !== 'lobby' && <>
        {!data.you && data.tableCount > 1 && <label>観戦テーブル<select value={table} onChange={e => setTable(Number(e.target.value))}>{Array.from({ length: data.tableCount }, (_, i) => <option key={i} value={i}>テーブル {i + 1}</option>)}</select></label>}
        <GameScreen data={data} pending={pending || !connected} action={action} />
      </>}
    </main>}
    <footer><span><b>◆</b> DARK AUCTION</span><span>コインはゲーム内の架空ポイントです。</span></footer>
    {rules && <Rules close={() => setRules(false)} />}
  </div>
}

function Countdown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(timer)
  }, [deadline])
  return <div className="countdown" aria-label="残り時間">{String(Math.max(0, Math.ceil((deadline - now) / 1000))).padStart(2, '0')}<small>秒</small></div>
}

function Bid({ cash, step, confirmed, pending, submit }: { cash: number; step: number; confirmed?: number; pending: boolean; submit: (amount: number) => Promise<unknown> }) {
  const [amount, setAmount] = useState('0')
  const [confirm, setConfirm] = useState(false)
  const max = Math.floor(cash / step) * step
  const n = Number(amount)
  const valid = amount !== '' && Number.isInteger(n) && n >= 0 && n <= max && n % step === 0
  if (confirmed !== undefined) return <p role="status">{confirmed ? number(confirmed) + ' コインで入札を確定しました。' : '辞退を確定しました。'}</p>
  return <div className="bid">
    <label>入札額（コイン）<input type="number" min={0} max={max} step={step} value={amount} disabled={confirm} onChange={e => setAmount(e.target.value)} /></label>
    <input type="range" aria-label="入札額スライダー" min={0} max={max} step={step} value={valid ? n : 0} disabled={confirm} onChange={e => setAmount(e.target.value)} />
    {confirm ? <div className="confirm">
      <p>{n === 0 ? 'このラウンドの入札を辞退しますか？' : number(n) + ' コインで入札しますか？'}</p>
      <button className="secondary" disabled={pending} onClick={() => setConfirm(false)}>変更する</button>
      <button className="gold-button" disabled={pending} onClick={() => submit(n)}>入札を確定</button>
    </div> : <button className="gold-button" disabled={pending || !valid} onClick={() => setConfirm(true)}>入札内容を確認</button>}
  </div>
}

function GameScreen({ data, pending, action }: { data: View; pending: boolean; action: (body: Action) => Promise<unknown> }) {
  const me = data.ranking.find(p => p.id === data.you)
  const result = data.result
  const winner = data.ranking.find(p => p.id === result?.winner)
  return <>
    <div className="game-heading"><div><p className="eyebrow">テーブル {data.tableNumber} · ラウンド {data.round} / {data.rounds}</p><h1>{phases[data.phase]}</h1></div>
      {data.deadline > 0 && <Countdown deadline={data.deadline} />}
      {me && <div className="cash"><small>あなたの所持金</small><strong>{number(me.cash)}</strong><small>コイン</small></div>}
    </div>
    {data.phase === 'finished' ? <FinalResults data={data} /> : <div className="game-grid">
      {data.item && <article className="panel lot">
        <LotImage image={data.item.image} name={data.item.category + 'のイメージ'} />
        <div className="lot-copy"><p className="eyebrow">{data.item.category}</p><h2>{data.item.name}</h2><p>{data.item.description}</p></div>
      </article>}
      <section className="panel game-action">
        <h2>{phases[data.phase]}</h2>
        {instructions[data.phase] && <p>{instructions[data.phase]}</p>}
        {data.appraisal && <div className="appraisal"><div className="eyebrow">◆ 秘密の鑑定書</div><small>推定価値</small><strong>{number(data.appraisal.low)} 〜 {number(data.appraisal.high)}</strong><small>コイン</small></div>}
        {data.phase === 'bid' && me && <Bid key={data.round} cash={me.cash} step={data.bidStep} pending={pending} confirmed={data.myBid} submit={amount => action({ type: 'bid', amount })} />}
        {result && <div className="settlement">
          <h3>{winner ? winner.name + ' が落札' : '未落札'}</h3>
          <p>ゲーム内の評価額 <b>{number(result.value)} コイン</b></p>
          {winner && <><p>落札金額 <b>{number(result.price)} コイン</b></p><p className={result.value >= result.price ? 'gain' : 'loss'}>{result.value >= result.price ? '利益' : '損失'} <b>{signed(result.value - result.price)} コイン</b></p></>}
          <ProductSource source={data.item?.source} /><ul className="players">{data.ranking.map(p => <li key={p.id}><span>{p.name}</span><span>{result.bids[p.id] ? number(result.bids[p.id]) + ' コイン' : '辞退'}</span></li>)}</ul>
        </div>}
      </section>
    </div>}
    <section className="panel ranking">
      <h2>{data.phase === 'finished' ? '最終ランキング' : 'ランキング'}</h2>
      <div className="scroll"><table><thead><tr>{['順位', 'ニックネーム', '所持金', '獲得数', '評価額', '累計損益', '総資産'].map(x => <th key={x}>{x}</th>)}</tr></thead>
        <tbody>{data.ranking.map(p => <tr key={p.id} className={p.id === data.you ? 'current' : ''}>
          <td>{p.rank}</td><th scope="row">{p.name}{p.id === data.you ? '（あなた）' : ''}</th>
          <td>{number(p.cash)}</td><td>{p.count}</td><td>{number(p.value)}</td><td className={p.profit < 0 ? 'loss' : 'gain'}>{signed(p.profit)}</td><td><strong>{number(p.total)}</strong></td>
        </tr>)}</tbody></table></div>
    </section>
    {data.phase === 'finished' && <section className="panel">
      <h2>コレクションと総資産の推移</h2>
      {data.ranking.map(p => <details key={p.id}><summary>{p.name} · {p.count} 点</summary>
        {p.purchases.length ? <ul className="collection">{p.purchases.map(purchase => <li key={purchase.round}><LotImage image={purchase.item.image} name={purchase.item.category + 'のイメージ'} /><div>{purchase.item.name}<br /><small>第{purchase.round}ラウンド · 評価額 {number(purchase.value)} · 落札額 {number(purchase.price)}</small><ProductSource source={purchase.item.source} /></div></li>)}</ul> : <p>獲得アイテムはありません。</p>}
        <div className="scroll"><table><thead><tr>{p.history.map((_, i) => <th key={i}>R{i + 1}</th>)}</tr></thead><tbody><tr>{p.history.map((total, i) => <td key={i}>{number(total)}</td>)}</tr></tbody></table></div>
      </details>)}
    </section>}
  </>
}

function ProductSource({ source }: { source?: { url: string; referencePrice: number } }) {
  if (!source) return null
  const label = new URL(source.url).hostname.endsWith('amazon.co.jp') ? 'Amazonで探す' : '掲載商品を見る'
  return <div><small>価格の目安 {number(source.referencePrice)}円</small> · <a href={source.url} target="_blank" rel="noreferrer">{label} ↗</a></div>
}

function FinalResults({ data }: { data: View }) {
  const sales = data.sales.filter(s => s.winner)
  const profit = [...sales].filter(s => s.value > s.price).sort((a, b) => (b.value - b.price) - (a.value - a.price))[0]
  const loss = [...sales].filter(s => s.value < s.price).sort((a, b) => (a.value - a.price) - (b.value - b.price))[0]
  const highest = [...sales].sort((a, b) => b.price - a.price)[0]
  return <section className="panel finale">
    <p className="eyebrow">◆ テーブル優勝</p><h2>{data.ranking.filter(p => p.rank === 1).map(p => p.name).join('、')}</h2>
    <dl>{([['最大の利益', profit], ['最大の損失', loss], ['最高額入札', highest]] as const).map(([label, sale]) =>
      <div key={label}><dt>{label}</dt><dd>{sale ? <>{data.ranking.find(p => p.id === sale.winner)?.name} · {sale.item.name}<br /><strong>{label === '最高額入札' ? number(sale.price) : signed(sale.value - sale.price)} コイン</strong></> : '該当なし'}</dd></div>)}</dl>
  </section>
}

createRoot(document.getElementById('root')!).render(<App />)
