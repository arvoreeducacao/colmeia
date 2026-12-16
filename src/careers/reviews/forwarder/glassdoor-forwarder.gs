const FORWARDED_LABEL = 'colmeia/glassdoor-forwarded'
const SEARCH = 'from:(glassdoor.com) newer_than:7d -label:colmeia-glassdoor-forwarded'
const PROPERTY_PREFIXES = ['COLMEIA', 'ENXAME']
const DONE_CODES = [202, 400]

function forwardMessage(url, token, message) {
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: `Bearer ${token}` },
    payload: JSON.stringify({
      messageId: message.getHeader('Message-ID') || message.getId(),
      from: message.getFrom(),
      subject: message.getSubject(),
      text: message.getPlainBody(),
      html: message.getBody(),
      receivedAt: message.getDate().toISOString(),
      senderVerified: null,
    }),
    muteHttpExceptions: true,
  })
  return DONE_CODES.includes(response.getResponseCode())
}

// biome-ignore lint/correctness/noUnusedVariables: Apps Script runs it from the trigger
function forwardGlassdoorAlerts() {
  const properties = PropertiesService.getScriptProperties()
  const property = (name) =>
    PROPERTY_PREFIXES.map((prefix) => properties.getProperty(`${prefix}_${name}`)).find(Boolean) || null
  const url = property('REVIEW_INBOUND_URL')
  const token = property('REVIEW_INBOUND_TOKEN')
  if (!url || !token) throw new Error('set COLMEIA_REVIEW_INBOUND_URL and COLMEIA_REVIEW_INBOUND_TOKEN')
  const label = GmailApp.getUserLabelByName(FORWARDED_LABEL) || GmailApp.createLabel(FORWARDED_LABEL)
  let forwarded = 0
  for (const thread of GmailApp.search(SEARCH, 0, 50)) {
    const results = thread.getMessages().map((message) => forwardMessage(url, token, message))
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
