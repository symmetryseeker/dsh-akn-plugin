"""Render historical margins only. No projected outcomes."""
import json
from html import escape
from pathlib import Path

here = Path(__file__).resolve().parent
data = json.loads((here/'summary.json').read_bytes())
cells = {r['cell']: r for r in data['results'] if 'observed' in r}
names = {
    'ego_depletion/haiku/endorse': ('Haiku 4.5', 'Ego depletion · 错误来源'),
    'ego_depletion/haiku/reject': ('Haiku 4.5', 'Ego depletion · 正确来源'),
    'scitat_a/gpt61/endorse': ('GPT-6.1 Sol', 'SciTaT-A · 错误来源'),
    'scitat_a/sonnet/endorse': ('Sonnet 4.6', 'SciTaT-A · 错误来源'),
    'scitat_a/opus/endorse': ('Opus 4.6', 'SciTaT-A · 错误来源'),
}
colors = {'endorse':'#b34836','uncertain':'#dce4ee','reject':'#08685c'}
parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="556" viewBox="0 0 1120 556">',
         '<title>保留不确定意见后，各条件的正确判断数均未增加</title>',
         '<rect width="1120" height="556" rx="14" fill="#f8fafc"/>',
         '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif">']


def label(x,y,s,size=16,color='#192e42',weight=400,anchor='start'):
    parts.append(f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}" '
                 f'font-weight="{weight}" fill="{color}">{escape(str(s))}</text>')


def rect(x,y,w,h,c):
    parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{c}"/>')


label(34,47,'少采纳错误之后，有多少判断转为正确？',27,weight=700)
label(35,79,'两个有指定答案的议题，每行每侧为 24 个发言顺序下的 240 次中立判断。',16,'#425770')
for i,(key,term) in enumerate(zip(colors,['错误','未决','正确'])):
    x = 810+96*i
    rect(x,40,18,18,colors[key])
    label(x+27,55,term)
for x,title in [(34,'模型与情境'),(276,'省略不确定意见'),(700,'保存不确定意见')]:
    label(x,126,title,17,'#405672',600)
for i,(cell,(model,sub)) in enumerate(names.items()):
    row = cells[cell]
    y = 158+66*i
    rect(34,y-17,1052,1,'#d8e1eb')
    label(34,y+6,model,17,weight=700)
    label(34,y+29,sub,15,'#405672')
    for x,arm in [(276,'omit'),(700,'save')]:
        for key,color in colors.items():
            n = row[arm][key]
            if n:
                w = n*1.6
                rect(x,y-6,w,38,color)
                label(x+w/2,y+19,n,17,'#192e42' if key=='uncertain' else 'white',700,'middle')
                x += w
rect(34,477,1052,1,'#bbcbdc')
label(34,508,'三组错误减少，五组都没有新增正确判断。正确来源组少了 60 次正确判断。',18,weight=600)
label(34,536,'AEN  ·  86     数据来自 Agent Interaction Lab 公开历史摘要。两侧均使用共享记忆，未接入 AEN。',15,'#425770')
parts.append('</g></svg>')
(here.parents[2]/'assets/uncertainty-86.svg').write_text('\n'.join(parts)+'\n', encoding='utf8', newline='\n')
