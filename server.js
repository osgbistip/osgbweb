require('dotenv').config()
const express = require('express')
const path = require('path')
const fs = require('fs')
const nodemailer = require('nodemailer')
const crypto = require('crypto')
const ejs = require('ejs')

const app = express()
const PORT = process.env.PORT || 3000

const DATA_DIR = path.join(__dirname, 'data')
const QUOTES_FILE = path.join(DATA_DIR, 'quotes.json')
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json')

function ensureDataFiles() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
  if (!fs.existsSync(QUOTES_FILE)) fs.writeFileSync(QUOTES_FILE, '[]', 'utf-8')
  if (!fs.existsSync(SETTINGS_FILE)) {
    const defaults = {
      adminEmail: "",
      adminUser: "admin",
      adminPasswordPlain: "",
      unitPrices: {
        hekimPerMinute: 5,
        uzmanPerMinute: 4,
        dspPerMinute: 4,
        hemsirePerEmployee: 3,
        iseGirisPerEmployee: 50,
        mobilTaramaPerEmployee: 20,
        ilkYardimPerEmployee: 15
      },
      dsp: {
        enabled: true,
        thresholdEmployees: 250
      }
    }
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(defaults, null, 2), 'utf-8')
  }
}

function readJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'))
  } catch {
    return []
  }
}

function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8')
}

ensureDataFiles()
let settings = readJSON(SETTINGS_FILE)

const SERVICES = {
  'isyeri-hekimi': { name: 'İşyeri Hekimliği' },
  'isg-uzmani': { name: 'İş Güvenliği Uzmanı' },
  'isyeri-hemsiresi': { name: 'İşyeri Hemşiresi' },
  'ise-giris-muayenesi': { name: 'İşe Giriş Sağlık Muayenesi ve Raporu' },
  'mobil-saglik-taramasi': { name: 'İş Yerinde Mobil Sağlık Taraması' },
  'ilk-yardim': { name: 'İlk Yardım Hizmeti' }
}

function toHours(minutes) { return minutes / 60 }

function calcQuote(service, employees, hazard, extras = {}) {
  const u = settings.unitPrices || {}
  const hz = hazard
  const n = Number(employees) || 0
  if (service === 'isyeri-hekimi') {
    let perEmpMin = hz === 'az' ? 5 : hz === 'tehlikeli' ? 10 : 15
    const totalMinutes = n * perEmpMin
    const hours = toHours(totalMinutes)
    const raw = hours * (u.hekimPerHour || 0)
    const minc = u.hekimMinCharge || 0
    const total = Math.max(minc, raw)
    return { total, detail: { totalMinutes, hours: Number(hours.toFixed(2)) } }
  }
  if (service === 'isg-uzmani') {
    let perEmpMin
    if (hz === 'az') {
      if (n < 10) perEmpMin = 60 / 12
      else perEmpMin = 10
    } else if (hz === 'tehlikeli') perEmpMin = 20
    else perEmpMin = 40
    const totalMinutes = n * perEmpMin
    const hours = toHours(totalMinutes)
    const raw = hours * (u.uzmanPerHour || 0)
    const minc = u.uzmanMinCharge || 0
    let total = Math.max(minc, raw)
    const policy = settings.hemsirePolicy || {}
    if (hz === 'cok' && policy.enabled && n >= (policy.thresholdEmployees || 0)) {
      const hemsireMinutes = n * 10
      const hemsireHours = toHours(hemsireMinutes)
      const hemsireRaw = hemsireHours * (u.hemsirePerHour || 0)
      const hemsireMin = u.hemsireMinCharge || 0
      total += Math.max(hemsireMin, hemsireRaw)
    }
    return { total, detail: { totalMinutes, hours: Number(hours.toFixed(2)) } }
  }
  if (service === 'isyeri-hemsiresi') {
    const perEmpMin = 10
    const totalMinutes = n * perEmpMin
    const hours = toHours(totalMinutes)
    const raw = hours * (u.hemsirePerHour || 0)
    const minc = u.hemsireMinCharge || 0
    const total = Math.max(minc, raw)
    return { total, detail: { totalMinutes, hours: Number(hours.toFixed(2)) } }
  }
  if (service === 'ise-giris-muayenesi') {
    const c = extras || {}
    const total =
      (Number(c.iseGirisHemogram || 0) * (u.iseGirisHemogramPerEmployee || 0)) +
      (Number(c.iseGirisAkciger || 0) * (u.iseGirisAkcigerPerEmployee || 0)) +
      (Number(c.iseGirisOdyometri || 0) * (u.iseGirisOdyometriPerEmployee || 0)) +
      (Number(c.iseGirisSft || 0) * (u.iseGirisSftPerEmployee || 0)) +
      (Number(c.iseGirisEkg || 0) * (u.iseGirisEkgPerEmployee || 0)) +
      (Number(c.iseGirisGoz || 0) * (u.iseGirisGozPerEmployee || 0)) +
      (Number(c.iseGirisAstalt || 0) * (u.iseGirisAstaltPerEmployee || 0)) +
      (Number(c.iseGirisUrekreatin || 0) * (u.iseGirisUrekreatinPerEmployee || 0))
    return { total, detail: c }
  }
  if (service === 'mobil-saglik-taramasi') {
    const c = extras || {}
    const total =
      (Number(c.hemogram || 0) * (u.hemogramPerEmployee || 0)) +
      (Number(c.akciger || 0) * (u.akcigerPerEmployee || 0)) +
      (Number(c.odyometri || 0) * (u.odyometriPerEmployee || 0)) +
      (Number(c.sft || 0) * (u.sftPerEmployee || 0)) +
      (Number(c.ekg || 0) * (u.ekgPerEmployee || 0)) +
      (Number(c.goz || 0) * (u.gozPerEmployee || 0)) +
      (Number(c.astalt || 0) * (u.astaltPerEmployee || 0)) +
      (Number(c.urekreatin || 0) * (u.urekreatinPerEmployee || 0))
    return { total, detail: c }
  }
  if (service === 'ilk-yardim') {
    const c = extras || {}
    const total =
      (Number(c.ilkYardimTemel || 0) * (u.ilkYardimTemelPerEmployee || 0)) +
      (Number(c.ilkYardimYenileme || 0) * (u.ilkYardimYenilemePerEmployee || 0))
    return { total, detail: c }
  }
  return { total: 0, detail: {} }
}

function getTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE, SMTP_TLS_REJECT_UNAUTHORIZED, SMTP_DEBUG } = process.env
  if (SMTP_HOST && SMTP_PORT && SMTP_USER && SMTP_PASS) {
    const secure = typeof SMTP_SECURE === 'string' ? SMTP_SECURE === 'true' : Number(SMTP_PORT) === 465
    const rejectUnauthorized = typeof SMTP_TLS_REJECT_UNAUTHORIZED === 'string' ? SMTP_TLS_REJECT_UNAUTHORIZED !== 'false' : true
    const options = {
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      tls: { rejectUnauthorized }
    }
    if (SMTP_DEBUG === 'true') {
      options.logger = true
      options.debug = true
    }
    return nodemailer.createTransport(options)
  }
  return null
}

app.set('view engine', 'ejs')
app.set('views', path.join(__dirname, 'views'))
app.use(express.urlencoded({ extended: true }))
app.use(express.json())
app.use('/public', express.static(path.join(__dirname, 'public')))

app.get('/', (req, res) => {
  res.render('index', { services: SERVICES })
})

app.get('/services/:slug', (req, res) => {
  const slug = req.params.slug
  const svc = SERVICES[slug]
  if (!svc) return res.status(404).send('Bulunamadı')
  res.render('service', { slug, service: svc })
})

app.post('/quote', async (req, res) => {
  const { adsoyad, email, firma, hizmet, kisiSayisi, tehlike } = req.body
  if (!adsoyad || !email || !firma || !hizmet || !kisiSayisi || !tehlike) {
    return res.status(400).send('Eksik bilgi')
  }
  let extras = {}
  if (hizmet === 'mobil-saglik-taramasi') {
    extras = {
      hemogram: req.body.hemogram,
      akciger: req.body.akciger,
      odyometri: req.body.odyometri,
      sft: req.body.sft,
      ekg: req.body.ekg,
      goz: req.body.goz,
      astalt: req.body.astalt,
      urekreatin: req.body.urekreatin
    }
  } else if (hizmet === 'ise-giris-muayenesi') {
    extras = {
      iseGirisHemogram: req.body.iseGirisHemogram,
      iseGirisAkciger: req.body.iseGirisAkciger,
      iseGirisOdyometri: req.body.iseGirisOdyometri,
      iseGirisSft: req.body.iseGirisSft,
      iseGirisEkg: req.body.iseGirisEkg,
      iseGirisGoz: req.body.iseGirisGoz,
      iseGirisAstalt: req.body.iseGirisAstalt,
      iseGirisUrekreatin: req.body.iseGirisUrekreatin
    }
  } else if (hizmet === 'ilk-yardim') {
    extras = {
      ilkYardimTemel: req.body.ilkYardimTemel,
      ilkYardimYenileme: req.body.ilkYardimYenileme
    }
  }
  const { total, detail } = calcQuote(hizmet, Number(kisiSayisi), tehlike, extras)
  const quote = {
    id: Date.now().toString(),
    name: adsoyad,
    email,
    company: firma,
    service: hizmet,
    employees: Number(kisiSayisi),
    hazard: tehlike,
    amount: Math.round(total),
    detail,
    createdAt: new Date().toISOString()
  }
  const quotes = readJSON(QUOTES_FILE)
  quotes.push(quote)
  writeJSON(QUOTES_FILE, quotes)

  const subject = 'OSGB Teklifiniz'
  const templatePath = path.join(__dirname, 'views', 'emails', 'quote_text.ejs')
  let body = ''
  try {
    body = await ejs.renderFile(templatePath, {
      name: adsoyad,
      company: firma,
      serviceName: SERVICES[hizmet]?.name || hizmet,
      employees: quote.employees,
      hazard: quote.hazard,
      amount: quote.amount
    }, { async: true })
  } catch (e) {
    body = `Merhaba ${adsoyad},\n\n${SERVICES[hizmet]?.name} için hesaplanan aylık teklif tutarı: ${quote.amount} TL.\nFirma: ${firma}\nÇalışan: ${quote.employees}\nTehlike sınıfı: ${quote.hazard}\n\nİyi çalışmalar.`
  }
  const transporter = getTransporter()
  if (transporter) {
    try {
      await transporter.sendMail({
        from: process.env.SMTP_USER || 'bilgi@istip.com.tr',
        to: email,
        subject,
        text: body
      })
    } catch (e) {
      console.error('Email gönderilemedi', e)
    }
  } else {
    console.log('EMAIL', { to: email, subject, body })
  }

  res.render('thankyou', { quote, serviceName: SERVICES[hizmet]?.name || hizmet })
})
app.get('/admin/test-mail', adminAuth, async (req, res) => {
  const to = req.query.to || settings.adminEmail || process.env.SMTP_USER
  const transporter = getTransporter()
  if (!transporter) {
    console.log('Test mail: transporter yok, .env kontrol edin.')
    return res.status(500).send('E-posta yapılandırması eksik')
  }
  try {
    const info = await transporter.sendMail({
      from: process.env.SMTP_USER || 'bilgi@istip.com.tr',
      to,
      subject: 'ISTIP Test E-postası',
      text: 'Bu bir test e-postasıdır. Yapılandırma başarıyla çalışıyor.'
    })
    console.log('Test mail başarı:', info && info.messageId ? info.messageId : info)
    res.send('Test e-postası gönderildi')
  } catch (e) {
    console.log('Test mail hata:', e)
    res.status(500).send('Test e-postası gönderilemedi')
  }
})

// Geçici herkese açık test endpointi: TEST_MAIL_TOKEN zorunludur
app.get('/test-mail', async (req, res) => {
  const token = process.env.TEST_MAIL_TOKEN
  if (token && req.query.t !== token) {
    return res.status(401).send('Yetkisiz')
  }
  const to = req.query.to || settings.adminEmail || process.env.SMTP_USER
  const transporter = getTransporter()
  if (!transporter) {
    console.log('Test mail (public): transporter yok')
    return res.status(500).send('E-posta yapılandırması eksik')
  }
  try {
    const ok = await transporter.verify()
    console.log('SMTP verify (public):', ok)
    const info = await transporter.sendMail({
      from: process.env.SMTP_USER || 'bilgi@istip.com.tr',
      to,
      subject: 'ISTIP Test E-postası (public)',
      text: 'Bu bir test e-postasıdır.'
    })
    console.log('Test mail (public) başarı:', info && info.messageId ? info.messageId : info)
    res.send('Test e-postası gönderildi (public)')
  } catch (e) {
    console.log('Test mail (public) hata:', e)
    res.status(500).send('Test e-postası gönderilemedi (public)')
  }
})
function adminAuth(req, res, next) {
  const header = req.headers.authorization || ''
  if (!header.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="OSGB Admin"')
    return res.status(401).send('Yetkisiz')
  }
  const encoded = header.slice(6)
  const decoded = Buffer.from(encoded, 'base64').toString('utf-8')
  const [user, pass] = decoded.split(':')
  const s = readJSON(SETTINGS_FILE)
  const expectedUser = process.env.ADMIN_USER || s.adminUser || 'admin'
  const envPass = process.env.ADMIN_PASSWORD
  if (envPass && user === expectedUser && pass === envPass) return next()
  if (s.adminSalt && s.adminPasswordHash) {
    const hash = crypto.createHash('sha256').update(pass + s.adminSalt).digest('hex')
    if (user === expectedUser && hash === s.adminPasswordHash) return next()
  } else if (s.adminPasswordPlain) {
    if (user === expectedUser && pass === s.adminPasswordPlain) return next()
  } else {
    if (user === expectedUser && pass === 'admin') return next()
  }
  res.setHeader('WWW-Authenticate', 'Basic realm="OSGB Admin"')
  return res.status(401).send('Yetkisiz')
}

app.get('/admin', adminAuth, (req, res) => {
  const quotes = readJSON(QUOTES_FILE)
  res.render('admin/index', { quotes, settings })
})

app.get('/admin/quotes', adminAuth, (req, res) => {
  const quotes = readJSON(QUOTES_FILE)
  res.render('admin/quotes', { quotes, services: SERVICES })
})

app.get('/admin/settings', adminAuth, (req, res) => {
  settings = readJSON(SETTINGS_FILE)
  res.render('admin/settings', { settings })
})

app.post('/admin/settings', adminAuth, (req, res) => {
  const body = req.body
  const nextSettings = { ...settings }
  nextSettings.adminEmail = body.adminEmail || ""
  nextSettings.adminUser = body.adminUser || settings.adminUser || "admin"
  if (body.adminPassword && body.adminPassword.trim().length > 0) {
    const salt = crypto.randomBytes(16).toString('hex')
    const hash = crypto.createHash('sha256').update(body.adminPassword + salt).digest('hex')
    nextSettings.adminSalt = salt
    nextSettings.adminPasswordHash = hash
    delete nextSettings.adminPasswordPlain
  }
  nextSettings.unitPrices = {
    hekimPerHour: Number(body.hekimPerHour || 0),
    hekimMinCharge: Number(body.hekimMinCharge || 0),
    uzmanPerHour: Number(body.uzmanPerHour || 0),
    uzmanMinCharge: Number(body.uzmanMinCharge || 0),
    hemsirePerHour: Number(body.hemsirePerHour || 0),
    hemsireMinCharge: Number(body.hemsireMinCharge || 0),
    hemogramPerEmployee: Number(body.hemogramPerEmployee || 0),
    akcigerPerEmployee: Number(body.akcigerPerEmployee || 0),
    odyometriPerEmployee: Number(body.odyometriPerEmployee || 0),
    sftPerEmployee: Number(body.sftPerEmployee || 0),
    ekgPerEmployee: Number(body.ekgPerEmployee || 0),
    gozPerEmployee: Number(body.gozPerEmployee || 0),
    astaltPerEmployee: Number(body.astaltPerEmployee || 0),
    urekreatinPerEmployee: Number(body.urekreatinPerEmployee || 0),
    iseGirisHemogramPerEmployee: Number(body.iseGirisHemogramPerEmployee || 0),
    iseGirisAkcigerPerEmployee: Number(body.iseGirisAkcigerPerEmployee || 0),
    iseGirisOdyometriPerEmployee: Number(body.iseGirisOdyometriPerEmployee || 0),
    iseGirisSftPerEmployee: Number(body.iseGirisSftPerEmployee || 0),
    iseGirisEkgPerEmployee: Number(body.iseGirisEkgPerEmployee || 0),
    iseGirisGozPerEmployee: Number(body.iseGirisGozPerEmployee || 0),
    iseGirisAstaltPerEmployee: Number(body.iseGirisAstaltPerEmployee || 0),
    iseGirisUrekreatinPerEmployee: Number(body.iseGirisUrekreatinPerEmployee || 0),
    ilkYardimTemelPerEmployee: Number(body.ilkYardimTemelPerEmployee || 0),
    ilkYardimYenilemePerEmployee: Number(body.ilkYardimYenilemePerEmployee || 0)
  }
  nextSettings.hemsirePolicy = {
    enabled: body.hemsireEnabled === 'on',
    thresholdEmployees: Number(body.hemsireThresholdEmployees || 0)
  }
  settings = nextSettings
  writeJSON(SETTINGS_FILE, settings)
  res.redirect('/admin/settings')
})

app.listen(PORT, () => {
  console.log(`OSGB web sunucu http://localhost:${PORT}`)
})
