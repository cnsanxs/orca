import json,sys,random,statistics as S
r=[json.loads(l) for f in sys.argv[1].split(',') for l in open(f)];arms=list(dict.fromkeys(x['arm'] for x in r));b=sys.argv[2] if len(sys.argv)>2 else 'node';arms.sort(key=lambda a:a!=b)
by={a:[x for x in r if x['arm']==a] for a in arms};print('load',S.median(x['load'] for x in r),{a:len(by[a]) for a in arms})
random.seed(1)
def row(n,f):
  o=[]
  for a in arms:
    v=[f(x) for x in by[a]];o.append(f'{a} {S.median(v):.1f}')
    if a!=b:
      d=[y-z for y,z in zip(v,[f(x) for x in by[b]])];bs=sorted(S.mean(random.choices(d,k=len(d))) for _ in range(4000));o.append(f'({S.mean(d):+.2f} [{bs[100]:+.2f},{bs[3900]:+.2f}] slower {sum(q>0 for q in d)}/{len(d)})')
  print(f'{n:13}',' '.join(o))
for k in r[0]['cells']: row(k,lambda x:x['cells'][k][0])
if 'typeIdle' in r[0]:
  row('idle p50',lambda x:x['typeIdle'][0])
  for i,n in enumerate(('p50','p95','max')): row('flood '+n,lambda x:x['typeFlood'][i])
if 'ctrlc' in r[0]: row('ctrlc mean',lambda x:S.mean(x['ctrlc']));row('ctrlc med',lambda x:S.median(x['ctrlc']));row('ctrlc p90',lambda x:sorted(x['ctrlc'])[int(.9*len(x['ctrlc']))])
if 'mem20' in r[0]:
  for m in('mem0','mem1','mem20'): row(m,lambda x:x[m]['pd']);row(m+' pss',lambda x:x[m]['pss'])
