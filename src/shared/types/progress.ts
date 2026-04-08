export interface SessionEntry {
  id: string
  timestamp: string
  chapterId: string
  bookId: string
  seriesId: string
  wordsAdded: number
}

export interface WordCountSession {
  date: string
  wordsWritten: number
  sessionsLog: SessionEntry[]
}
