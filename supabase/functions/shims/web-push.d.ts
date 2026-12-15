declare function webpush(...args: any[]): Promise<unknown>

declare namespace webpush {
  function setVapidDetails(...args: any[]): void
  function sendNotification(...args: any[]): Promise<unknown>
}

export default webpush
