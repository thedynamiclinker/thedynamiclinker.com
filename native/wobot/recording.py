"""Install Wobot's private, user-consented recording components."""
from pathlib import Path
import shutil

from voice import edit


def install_recording(main):
    src = main / 'java/io/github/colonelpanic8/freefall/recording'
    src.mkdir(exist_ok=True)
    for name in ('RecordingControl', 'RecordingMixer', 'RecordingService', 'RecordingWriter'):
        shutil.copy(Path(__file__).parent / 'recording' / (name + '.kt'), src)
    manifest = main / 'AndroidManifest.xml'
    permission = '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />'
    edit(manifest, permission, permission + '''
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />''')
    edit(manifest, '    </application>', '''
        <activity
            android:name=".recording.RecordingConsentActivity"
            android:exported="false"
            android:excludeFromRecents="true"
            android:taskAffinity="" />
        <service
            android:name=".recording.RecordingService"
            android:exported="false"
            android:foregroundServiceType="mediaProjection" />
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="${applicationId}.recordings"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/wobot_recordings" />
        </provider>
    </application>''')
    (main / 'res/xml/wobot_recordings.xml').write_text('''<?xml version="1.0" encoding="utf-8"?>
<paths>
    <external-files-path name="movies" path="Movies/Wobot/" />
</paths>
''')
