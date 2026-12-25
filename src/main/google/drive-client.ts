import { Readable } from 'node:stream'
import { google, type drive_v3 } from 'googleapis'
import { assertLoopbackTestEndpoint } from '../security/url-validation'

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

export class DriveClient {
  private readonly drive: drive_v3.Drive

  constructor(
    auth: Parameters<typeof google.drive>[0]['auth'],
    options: { rootUrl?: string } = {}
  ) {
    const rootUrl = options.rootUrl
      ? assertLoopbackTestEndpoint(options.rootUrl, 'Drive rootUrl')
      : undefined
    this.drive = google.drive({
      version: 'v3',
      auth,
      rootUrl
    })
  }

  async listDocs(parentId?: string): Promise<
    Array<{ id: string; name: string; modifiedTime?: string; parents?: string[] }>
  > {
    const queryParts = ["mimeType = 'application/vnd.google-apps.document'", 'trashed = false']
    if (parentId) {
      queryParts.push(`'${escapeDriveQueryValue(parentId)}' in parents`)
    }

    const response = await this.drive.files.list({
      q: queryParts.join(' and '),
      fields: 'files(id,name,modifiedTime,parents)',
      orderBy: 'modifiedTime desc',
      pageSize: 100
    })

    return (response.data.files ?? [])
      .filter(
        (file): file is drive_v3.Schema$File & { id: string; name: string } =>
          Boolean(file.id && file.name)
      )
      .map((file) => ({
        id: file.id,
        name: file.name,
        modifiedTime: file.modifiedTime ?? undefined,
        parents: file.parents ?? undefined
      }))
  }

  async exportDoc(fileId: string): Promise<string> {
    return this.exportDocAs(fileId, 'text/plain')
  }

  async exportDocAs(fileId: string, mimeType: string): Promise<string> {
    const response = await this.drive.files.export(
      {
        fileId,
        mimeType
      },
      {
        responseType: 'arraybuffer'
      }
    )

    return Buffer.from(response.data as ArrayBuffer).toString('utf-8')
  }

  async createDoc(name: string, html: string, parentId?: string): Promise<string> {
    const response = await this.drive.files.create({
      requestBody: {
        name,
        mimeType: 'application/vnd.google-apps.document',
        parents: parentId ? [parentId] : undefined
      },
      media: {
        mimeType: 'text/html',
        body: Readable.from([html])
      },
      fields: 'id'
    })

    return response.data.id ?? ''
  }

  async getFileMetadata(
    fileId: string
  ): Promise<{ id: string; modifiedTime?: string; headRevisionId?: string }> {
    const response = await this.drive.files.get({
      fileId,
      fields: 'id,modifiedTime,headRevisionId'
    })

    return {
      id: response.data.id ?? fileId,
      modifiedTime: response.data.modifiedTime ?? undefined,
      headRevisionId: response.data.headRevisionId ?? undefined
    }
  }

  async updateDoc(
    fileId: string,
    html: string
  ): Promise<{ modifiedTime?: string; headRevisionId?: string }> {
    const response = await this.drive.files.update({
      fileId,
      fields: 'id,modifiedTime,headRevisionId',
      media: {
        mimeType: 'text/html',
        body: Readable.from([html])
      }
    })
    return {
      modifiedTime: response.data.modifiedTime ?? undefined,
      headRevisionId: response.data.headRevisionId ?? undefined
    }
  }
}
