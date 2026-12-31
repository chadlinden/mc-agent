# makes a planner map from the saved world: realmap.py <region dir> <x> <z> <out>
import struct,zlib,gzip,os,sys,json,array
R,px,pz,out=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4]
def nbt(b):
    p=[0]
    def u(f):
        v=struct.unpack_from(f,b,p[0])[0];p[0]+=struct.calcsize(f);return v
    def st(): n=u('>H');s=b[p[0]:p[0]+n].decode('utf8','replace');p[0]+=n;return s
    def val(t):
        if t in(1,2,3,4,5,6):return u({1:'>b',2:'>h',3:'>i',4:'>q',5:'>f',6:'>d'}[t])
        if t==7: n=u('>i');p[0]+=n;return None
        if t==8:return st()
        if t==9:
            e=u('>b');n=u('>i');return [val(e) for _ in range(n)]
        if t==10:
            o={}
            while True:
                k=u('>b')
                if k==0:return o
                nm=st();o[nm]=val(k)
        n=u('>i');f='>%d%s'%(n,'i' if t==11 else 'Q');v=struct.unpack_from(f,b,p[0]);p[0]+=struct.calcsize(f);return v
    t=u('>b');st();return val(t)
LO,HI=30,190;SY=HI-LO+1;r=8;x0=((px>>4)-r)<<4;z0=((pz>>4)-r)<<4;S=(2*r+1)*16
cells=array.array('H',[0xffff])*(S*S*SY);pal=[];ids={}
for cx in range(x0>>4,(x0+S)>>4):
  for cz in range(z0>>4,(z0+S)>>4):
    f=R+'/r.%d.%d.mca'%(cx>>5,cz>>5)
    if not os.path.exists(f):continue
    with open(f,'rb') as h:
        h.seek(4*((cx&31)+(cz&31)*32));e=struct.unpack('>I',h.read(4))[0]
        if not e:continue
        h.seek((e>>8)*4096);n,c=struct.unpack('>IB',h.read(5));d=h.read(n-1)
    c=nbt(zlib.decompress(d) if c==2 else gzip.decompress(d) if c==1 else d)
    for s in c['sections']:
        y0=s['Y']*16
        if y0+15<LO or y0>HI or 'block_states' not in s:continue
        P=[]
        for q in s['block_states']['palette']:
            k=q['Name']+('['+','.join(a+'='+b for a,b in sorted(q['Properties'].items()))+']' if 'Properties' in q else '')
            if k not in ids: ids[k]=len(pal);pal.append(k)
            P.append(ids[k])
        D=s['block_states'].get('data');bits=max(4,(len(P)-1).bit_length());per=64//bits;m=(1<<bits)-1
        for i in range(4096):
            y=y0+(i>>8)
            if y<LO or y>HI:continue
            v=P[(D[i//per]>>((i%per)*bits))&m] if D else P[0]
            cells[(((cx<<4)+(i&15)-x0)*S+(cz<<4)+((i>>4)&15)-z0)*SY+y-LO]=v
h=json.dumps({'min':[x0,LO,z0],'size':[S,SY,S],'palette':pal}).encode();cells.byteswap()
open(out,'wb').write(struct.pack('>I',len(h))+h+cells.tobytes())
