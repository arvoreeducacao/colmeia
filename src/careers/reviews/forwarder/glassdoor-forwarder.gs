const FORWARDED_LABEL = 'colmeia/glassdoor-forwarded'
const SEARCH = 'from:glassdoor newer_than:7d -label:colmeia-glassdoor-forwarded'
const URL_PROPERTY = 'COLMEIA_REVIEW_INBOUND_URL'
const DONE_CODES = [202, 400]

function inboundUrl() {
  const url = PropertiesService.getScriptProperties().getProperty(URL_PROPERTY)
  if (!url) throw new Error(`set ${URL_PROPERTY}`)
  return url
}

function send(url, body) {
  return UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: `Bearer ${ScriptApp.getIdentityToken()}` },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
    followRedirects: false,
  }).getResponseCode()
}

function forwardMessage(url, message) {
  const code = send(url, {
    messageId: message.getHeader('Message-ID') || message.getId(),
    from: message.getFrom(),
    subject: message.getSubject(),
    text: message.getPlainBody(),
    html: message.getBody(),
    receivedAt: message.getDate().toISOString(),
    senderVerified: null,
  })
  return DONE_CODES.includes(code)
}

// biome-ignore lint/correctness/noUnusedVariables: Apps Script runs it from the trigger
function forwardGlassdoorAlerts() {
  const url = inboundUrl()
  const label = GmailApp.getUserLabelByName(FORWARDED_LABEL) || GmailApp.createLabel(FORWARDED_LABEL)
  let forwarded = 0
  for (const thread of GmailApp.search(SEARCH, 0, 50)) {
    const results = thread.getMessages().map((message) => forwardMessage(url, message))
    if (results.every(Boolean)) {
      thread.addLabel(label)
      forwarded++
    }
  }
  return forwarded
}

// biome-ignore lint/correctness/noUnusedVariables: run once by hand in the Apps Script editor
function installGlassdoorForwarder() {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === 'forwardGlassdoorAlerts') ScriptApp.deleteTrigger(trigger)
  }
  ScriptApp.newTrigger('forwardGlassdoorAlerts').timeBased().everyMinutes(10).create()
}

// biome-ignore lint/correctness/noUnusedVariables: run by hand in the Apps Script editor
function showScriptIdentity() {
  const payload = ScriptApp.getIdentityToken().split('.')[1]
  const claims = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(payload)).getDataAsString())
  console.log(`Caixa: ${claims.email}\nCódigo do script: ${claims.aud}`)
}

// biome-ignore lint/correctness/noUnusedVariables: run by hand in the Apps Script editor
function testColmeiaConnection() {
  const code = send(inboundUrl(), {})
  console.log(code === 400 ? 'Conexão pronta.' : `A Colmeia não aceitou a conexão (resposta ${code}).`)
}
