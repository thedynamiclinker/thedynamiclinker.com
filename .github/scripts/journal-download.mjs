// Only these two public packages belong on this Worker. Signed iOS releases stay private.
import android from './journal.apk'
import ios from './unsigned.ipa'
import info from './public.json'

const routes = new Map([
  ['/yhwh/android/yhwh-journal.apk', [android, info.android, 'application/vnd.android.package-archive']],
  ['/yhwh/ios/yhwh-journal-unsigned.ipa', [ios, info.ios, 'application/octet-stream']]
])

export default {
  fetch(request) {
    const path = new URL(request.url).pathname
    const entry = routes.get(path)
    if (!entry) return new Response(null, {status: 404})
    if (!['GET','HEAD'].includes(request.method)) return new Response(null, {status: 405, headers: {Allow:'GET, HEAD'}})
    const [data, release, type] = entry
    const tag = '"sha256-' + release.sha256 + '"'
    const headers = new Headers({
      'Cache-Control': 'no-cache',
      'Content-Type': type,
      'Content-Disposition': 'attachment; filename="' + path.split('/').pop() + '"',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Journal-Build': String(release.version),
      'Last-Modified': release.time,
      'ETag': tag,
    })
    if (request.headers.get('If-None-Match') === tag) return new Response(null, {status:304, headers})
    headers.set('Accept-Ranges', 'bytes')
    let status = 200
    let body = data
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '')
    if (range && request.method === 'GET' && (!request.headers.has('If-Range') || request.headers.get('If-Range') === tag)) {
      const size = data.byteLength
      const start = range[1] ? Number(range[1]) : Math.max(0, size-Number(range[2]))
      const end = range[1] && range[2] ? Math.min(size-1,Number(range[2])) : size-1
      if (start > end || start >= size) {
        headers.set('Content-Range', 'bytes */'+size)
        return new Response(null, {status:416, headers})
      }
      status = 206
      body = data.slice(start,end+1)
      headers.set('Content-Range', 'bytes '+start+'-'+end+'/'+size)
    }
    headers.set('Content-Length', String(body.byteLength))
    return new Response(request.method === 'HEAD' ? null : body, {status,headers})
  }
}
