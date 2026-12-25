import json,sys,statistics as s
L=lambda f:[json.loads(x) for x in open(f)]
fs=sys.argv[1:]; d=[L(f) for f in fs]
print('case      ',*fs,'last/first')
for k in d[-1][0]:
  m=[s.median(r[k] for r in x) for x in d if k in x[0]]
  print(f'{k:10}',*(f'{v:9.1f}' for v in m),f'{m[-1]/m[0]:.2f}x')
