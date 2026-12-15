export const phishingRoute = '/tracks/phishing'
export const newCampaignRoute = `${phishingRoute}/campaigns/new`
export const editCampaignRoute = (id: string) => `${phishingRoute}/campaigns/${encodeURIComponent(id)}`
