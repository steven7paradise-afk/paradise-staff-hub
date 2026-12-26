"""Only transport and curated playlist commands for the Ingresso group."""
import base64
import ipaddress
import json
import re
import sys
import time
import urllib.request
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
from cryptography.hazmat.primitives.serialization import load_pem_private_key

ROOT = Path('/var/lib/paradise-sonos')
UID = 'RINCON_74CA60B54DAE01400'
URL = 'https://www.staff-paradise.tech/api/integrations/salon-audio'
QUEUE = 'x-rincon-queue:' + UID + '#0'
active = None

def soap(host, action, **args):
    group = action == 'GetZoneGroupState'
    service = 'ZoneGroupTopology' if group else 'AVTransport'
    path = '/ZoneGroupTopology/Control' if group else '/MediaRenderer/AVTransport/Control'
    ns = 'urn:schemas-upnp-org:service:' + service + ':1'
    params = '' if group else '<InstanceID>0</InstanceID>'
    params += ''.join(f'<{k}>{escape(str(v))}</{k}>' for k, v in args.items())
    body = ('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
            's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">'
            f'<s:Body><u:{action} xmlns:u="{ns}">{params}</u:{action}></s:Body></s:Envelope>')
    req = urllib.request.Request('http://'+host+':1400'+path, body.encode(),
          {'Content-Type':'text/xml; charset=utf-8','SOAPACTION': f'"{ns}#{action}"'})
    with urllib.request.urlopen(req,timeout=2) as res:
        root = ET.fromstring(res.read(512000))
    return {i.tag.split('}')[-1]: i.text or '' for i in root.iter() if not len(i)}

def group_state():
    host = json.loads((ROOT/'sonos-addresses.json').read_text())[UID]
    if ipaddress.ip_address(host) not in ipaddress.ip_network('192.168.88.0/24'):
        raise ValueError('address')
    groups = ET.fromstring(soap(host,'GetZoneGroupState')['ZoneGroupState'])
    g = next(g for g in groups.iter('ZoneGroup') if g.get('Coordinator')==UID)
    members = tuple(sorted(m.get('UUID') for m in g.iter('ZoneGroupMember')))
    if not any(m.get('UUID')==UID and m.get('Location','').startswith('http://'+host+':1400/') for m in g.iter('ZoneGroupMember')):
        raise ValueError('coordinator')
    return host, members

def seconds(t):
    return sum(int(p)*60**i for i,p in enumerate(reversed(t.split(':')))) if re.fullmatch(r'\d+:\d+:\d+',t) else 0

def observe():
    global active
    host,members = group_state()
    info = soap(host,'GetPositionInfo')
    state = soap(host,'GetTransportInfo')['CurrentTransportState']
    meta = info.get('TrackMetaData','')
    root = ET.fromstring(meta) if meta.startswith('<') else ET.Element('empty')
    def label(field):
        value = root.findtext('.//{*}'+field) or ''
        return '' if '://' in value or value.startswith(('x-','spotify:')) else value[:120]
    number = int(info.get('Track') or 0)
    if active and not active[1]<=number<active[1]+active[2]:
        active = None
    reading = dict(online=True,title=label('title'),artist=label('creator'),rooms=len(members),
                   playing=state=='PLAYING',duration=seconds(info.get('TrackDuration','')),
                   position=seconds(info.get('RelTime','')),playlist=active[0] if active else '')
    return reading,(host,members,info.get('TrackURI',''),number)

def execute(c,snapshot):
    global active
    host,members,uri,number=snapshot
    def write(action,**args):
        if time.time()*1000>=c['until']:
            raise TimeoutError()
        return soap(host,action,**args)
    if group_state()!=(host,members) or soap(host,'GetPositionInfo').get('TrackURI','')!=uri:
        return False
    action=c['action']
    if action=='select':
        key=c['id']
        if not re.fullmatch('[A-Za-z0-9]{22}',key):
            return False
        # Use the already linked Spotify account; preserve the existing Sonos queue.
        source='1006206cspotify%3aplaylist%3a'+key
        target='x-rincon-cpcontainer:'+source+'?sid=9&flags=8300&sn=2'
        md=('<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
            'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item id="'+source+'" parentID="0" restricted="true">'
            '<dc:title>Spotify</dc:title><upnp:class>object.container.playlistContainer</upnp:class>'
            '<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">SA_RINCON2311_X_#Svc2311-0-Token</desc></item></DIDL-Lite>')
        added=write('AddURIToQueue',EnqueuedURI=target,EnqueuedURIMetaData=md,DesiredFirstTrackNumberEnqueued=0,EnqueueAsNext=0)
        first,count=int(added['FirstTrackNumberEnqueued']),int(added['NumTracksAdded'])
        if count<=0 or first<1:return False
        if soap(host,'GetMediaInfo')['CurrentURI']!=QUEUE:
            write('SetAVTransportURI',CurrentURI=QUEUE,CurrentURIMetaData='')
        write('Seek',Unit='TRACK_NR',Target=first)
        write('Play',Speed=1)
        active=(key,first,count)
    elif action in ('play','pause','next','previous'):
        write(action.title(),**({'Speed':1} if action=='play' else {}))
    else:
        return False
    for _ in range(5):
        time.sleep(.45)
        reading,after=observe()
        if after[:2]!=(host,members):return False
        if action=='select' and reading['playing'] and after[3]==first and 'spotify' in after[2]:return True
        if action=='play' and reading['playing']:return True
        if action=='pause' and not reading['playing']:return True
        if action in ('next','previous') and after[2:]!=snapshot[2:]:return True
    return False

def run():
    key=load_pem_private_key((ROOT/'staff-music/signing.pem').read_bytes(),password=None)
    result=None
    while True:
        try:
            reading,snapshot=observe()
        except Exception:
            reading,snapshot={'online':False},None
        try:
            data=json.dumps(dict(time=int(time.time()*1000),reading=reading,result=result)).encode()
            req=urllib.request.Request(URL,data,{'Content-Type':'application/json','X-Audio-Signature':base64.b64encode(key.sign(data)).decode()})
            with urllib.request.urlopen(req,timeout=5) as res:
                if res.url!=URL:raise ValueError('redirect')
                c=json.load(res).get('command')
            result=None
            if c and snapshot:
                result=dict(nonce=c['nonce'],ok=False)
                result['ok']=execute(c,snapshot)
                continue
        except Exception as exc:
            print(type(exc).__name__,flush=True)
        time.sleep(3 if reading['online'] else 6)

if __name__=='__main__':
    if '--check' in sys.argv:
        r,_=observe()
        print('online:',r['online'],'rooms:',r['rooms'],'playing:',r['playing'])
    else:
        run()

