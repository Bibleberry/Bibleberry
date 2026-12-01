type PublicationIntent = {
  readonly publicationStatus?: unknown
  readonly editorialStatus?: unknown
}

/** Existing published documents retain their explicitly recorded release intent. */
export function isScheduledMonth(document: PublicationIntent): boolean {
  return (document.publicationStatus ?? document.editorialStatus) === 'scheduled'
}

/** An explicit current status controls eligibility whenever present. */
export function isReleasedCard(document: PublicationIntent): boolean {
  return document.publicationStatus == null
    ? document.editorialStatus === 'approved'
    : document.publicationStatus === 'released'
}
