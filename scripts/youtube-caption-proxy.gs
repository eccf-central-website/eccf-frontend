/**
 * YouTube caption proxy — Google Apps Script
 * ------------------------------------------
 * Why this exists
 * ---------------
 * YouTube blocks caption requests that originate from cloud provider IP ranges
 * (Vercel, AWS, Azure, GCP VMs). A request from the website therefore gets
 * "Sign in to confirm you're not a bot" instead of caption tracks.
 *
 * This script performs the same fetch from Google's own Apps Script
 * infrastructure and returns the raw caption file. The website calls this
 * endpoint instead of hitting YouTube directly.
 *
 * Deploy
 * ------
 * 1. https://script.google.com  ->  New project
 * 2. Paste this file into Code.gs
 * 3. Set SHARED_SECRET to a long random string.
 * 4. Deploy -> New deployment -> Web app
 *      Execute as:      Me
 *      Who has access:  Anyone
 * 5. Copy the /exec URL and set these in Vercel:
 *      YOUTUBE_CAPTION_PROXY_URL=<.../exec>
 *      YOUTUBE_CAPTION_PROXY_SECRET=<same SHARED_SECRET>
 *
 * Sanity check
 * ------------
 *   <exec-url>?key=<secret>&videoId=fC9rjQYyJ3M
 * returns JSON: { ok, client, format, chars, body } — `body` is the raw srv1
 * caption XML that lib/sermon-ai/vtt.ts already knows how to parse.
 */

var SHARED_SECRET = 'change-me-to-a-long-random-string'

/**
 * Clients ordered by how likely they are to return captions without a PO token.
 * `web_embedded`, `tv` and `android_vr` are the ones yt-dlp lists as not
 * requiring attestation, so they are tried first.
 */
var CLIENTS = [
  {
    name: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
    userAgent:
      'Mozilla/5.0 (PlayStation; PlayStation 4/12.00) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Safari/605.1.15',
    context: {
      clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
      clientVersion: '2.0',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'ANDROID_VR',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1) gzip',
    context: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.60.19',
      androidSdkVersion: 32,
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'WEB_EMBEDDED_PLAYER',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    context: {
      clientName: 'WEB_EMBEDDED_PLAYER',
      clientVersion: '1.20241201.01.00',
      hl: 'en',
      gl: 'US',
      // The embedded player refuses requests without an embedder identity.
      thirdParty: { embedUrl: 'https://www.eccffamily.org/' },
    },
  },
  {
    name: 'MWEB',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    context: {
      clientName: 'MWEB',
      clientVersion: '2.20241202.07.00',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'ANDROID',
    userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
    context: {
      clientName: 'ANDROID',
      clientVersion: '20.10.38',
      androidSdkVersion: 34,
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'IOS',
    userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)',
    context: {
      clientName: 'IOS',
      clientVersion: '20.10.4',
      deviceModel: 'iPhone16,2',
      hl: 'en',
      gl: 'US',
    },
  },
]

function doGet(e) {
  var params = (e && e.parameter) || {}

  if (String(params.key || '') !== SHARED_SECRET) {
    return out({ ok: false, error: 'unauthorized' })
  }

  var videoId = String(params.videoId || '').trim()
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return out({ ok: false, error: 'invalid videoId' })
  }

  return out(fetchCaptions(videoId))
}

/** Run from the editor to check one video without deploying. */
function testFetch() {
  Logger.log(JSON.stringify(fetchCaptions('fC9rjQYyJ3M'), null, 2))
}

function out(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  )
}

function fetchCaptions(videoId) {
  var attempts = []

  for (var i = 0; i < CLIENTS.length; i++) {
    var client = CLIENTS[i]
    var attempt = { client: client.name, status: null, tracks: 0, note: null }

    try {
      var payload = {
        context: { client: client.context },
        videoId: videoId,
      }
      if (client.context.thirdParty) {
        payload.context.thirdParty = client.context.thirdParty
      }

      var res = UrlFetchApp.fetch(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'post',
          contentType: 'application/json',
          headers: {
            'User-Agent': client.userAgent,
            'Accept-Language': 'en-US,en;q=0.9',
          },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true,
          followRedirects: true,
        }
      )

      var json = null
      try {
        json = JSON.parse(res.getContentText())
      } catch (parseErr) {
        attempt.note = 'non-JSON response'
      }

      if (!json) {
        attempts.push(attempt)
        continue
      }

      var play = json.playabilityStatus || {}
      attempt.status = play.status || null
      if (play.reason) attempt.note = play.reason

      var renderer = json.captions && json.captions.playerCaptionsTracklistRenderer
      var tracks = (renderer && renderer.captionTracks) || []
      attempt.tracks = tracks.length

      if (tracks.length === 0) {
        attempts.push(attempt)
        continue
      }

      var chosen = pickTrack(tracks)
      var file = downloadTrack(chosen, client.userAgent)
      attempt.downloadChars = file.chars

      if (file.body) {
        return {
          ok: true,
          client: client.name,
          language: chosen.languageCode || null,
          kind: chosen.kind || null,
          format: file.format,
          chars: file.chars,
          body: file.body,
          attempts: attempts,
        }
      }

      attempt.note = file.note || 'caption download was empty'
    } catch (err) {
      attempt.note = String((err && err.message) || err)
    }

    attempts.push(attempt)
  }

  return {
    ok: false,
    error: 'No client returned captions.',
    attempts: attempts,
  }
}

/** Prefers English, then a manually authored track over auto-generated. */
function pickTrack(tracks) {
  var isEnglish = function (t) {
    return t.languageCode && String(t.languageCode).toLowerCase().indexOf('en') === 0
  }
  var manual = tracks.filter(function (t) {
    return t.kind !== 'asr'
  })

  for (var i = 0; i < manual.length; i++) {
    if (isEnglish(manual[i])) return manual[i]
  }
  for (var j = 0; j < tracks.length; j++) {
    if (isEnglish(tracks[j])) return tracks[j]
  }
  return manual[0] || tracks[0]
}

function downloadTrack(track, userAgent) {
  if (!track || !track.baseUrl) {
    return { body: null, chars: 0, note: 'track has no baseUrl' }
  }

  var formats = ['srv1', 'vtt', 'srv3']
  var note = null

  for (var f = 0; f < formats.length; f++) {
    try {
      var res = UrlFetchApp.fetch(track.baseUrl + '&fmt=' + formats[f], {
        method: 'get',
        headers: {
          'User-Agent': userAgent,
          'Accept-Language': 'en-US,en;q=0.9',
        },
        muteHttpExceptions: true,
        followRedirects: true,
      })

      var body = res.getContentText() || ''
      if (body.length > 0) {
        return { body: body, chars: body.length, format: formats[f] }
      }
      note = 'empty body for ' + formats[f]
    } catch (err) {
      note = String((err && err.message) || err)
    }
  }

  return { body: null, chars: 0, note: note }
}
