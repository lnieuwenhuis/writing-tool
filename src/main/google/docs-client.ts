import { google, type docs_v1 } from 'googleapis'

export class DocsClient {
  private readonly docs: docs_v1.Docs

  constructor(auth: Parameters<typeof google.docs>[0]['auth']) {
    this.docs = google.docs({
      version: 'v1',
      auth
    })
  }

  async getDocument(documentId: string): Promise<docs_v1.Schema$Document> {
    const response = await this.docs.documents.get({
      documentId
    })

    return response.data
  }

  async batchUpdate(
    documentId: string,
    requests: docs_v1.Schema$Request[]
  ): Promise<void> {
    if (requests.length === 0) {
      return
    }

    await this.docs.documents.batchUpdate({
      documentId,
      requestBody: {
        requests
      }
    })
  }
}
