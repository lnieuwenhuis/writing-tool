import { google, type docs_v1 } from 'googleapis'
import { assertLoopbackTestEndpoint } from '../security/url-validation'

export class DocsClient {
  private readonly docs: docs_v1.Docs

  constructor(
    auth: Parameters<typeof google.docs>[0]['auth'],
    options: { rootUrl?: string } = {}
  ) {
    const rootUrl = options.rootUrl
      ? assertLoopbackTestEndpoint(options.rootUrl, 'Docs rootUrl')
      : undefined
    this.docs = google.docs({
      version: 'v1',
      auth,
      rootUrl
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
    requests: docs_v1.Schema$Request[],
    writeControl?: docs_v1.Schema$WriteControl
  ): Promise<{ requiredRevisionId?: string }> {
    if (requests.length === 0) {
      return {}
    }

    const response = await this.docs.documents.batchUpdate({
      documentId,
      requestBody: {
        requests,
        ...(writeControl ? { writeControl } : {})
      }
    })
    return {
      requiredRevisionId: response.data.writeControl?.requiredRevisionId ?? undefined
    }
  }
}
