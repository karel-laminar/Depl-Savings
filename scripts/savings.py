#!/usr/bin/env python3
"""Portable, standard-library-only weekly CSV archive and calculation CLI.

No network, Downloads lookup, Home-card readings, or external context is used.
See docs/CALCULATIONS.md and AGENTS.md before changing metric definitions.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import re
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

REPO_ROOT = Path(__file__).resolve().parents[1]
ALGORITHM_VERSION = '1.0.1'
SUCCESS = {'downloaded', 'empty_export'}
METRICS = ('time', 'caustic')


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)+'\n', encoding='utf-8', newline='\n')


def checksum(blob):
    return hashlib.sha256(blob).hexdigest()


def period(start):
    first = date.fromisoformat(start)
    if first.isoformat() != start or first.weekday() != 0:
        raise ValueError('week-start must be an ISO YYYY-MM-DD Monday')
    end = (first+timedelta(days=6)).isoformat()
    return start, end, f'{start}__{end}'


def canonical_raw(site_id, start):
    start, end, key = period(start)
    return f'data/raw/{site_id}/{start[:4]}/{site_id}__{key}__insights-summary.csv'


def load_config(root):
    config = read_json(root/'config/sites.json')
    ids = [s['id'] for s in config['sites']]
    if len(ids) != len(set(ids)) or any(not re.fullmatch('[a-z0-9]+(?:-[a-z0-9]+)*', i) for i in ids):
        raise ValueError('Site IDs must be unique lowercase ASCII slugs')
    for site in config['sites']:
        names = [normalize(x['name']) for x in site['lines']]
        if len(names) != len(set(names)):
            raise ValueError(f'Ambiguous normalized line names: {site["id"]}')
        if len({x['device_id'] for x in site['lines']}) != len(site['lines']):
            raise ValueError(f'Duplicate device IDs: {site["id"]}')
    return config


def parse_csv(blob):
    reader = csv.DictReader(io.StringIO(blob.decode('utf-8-sig'), newline=''))
    headers = reader.fieldnames or []
    if not headers or len(headers) != len(set(headers)) or 'device_name' not in headers:
        raise ValueError('CSV must have unique headers including device_name')
    rows = list(reader)
    if any(None in row or any(v is None for v in row.values()) for row in rows):
        raise ValueError('CSV row has a different field count from its header')
    if any(not r['device_name'].strip() for r in rows):
        raise ValueError('CSV record has an empty device_name')
    return headers, rows


def load_week(root, start):
    config = load_config(root)
    start, end, key = period(start)
    path = root/'manifests'/f'{key}.json'
    manifest = read_json(path)
    p = manifest['reporting_period']
    if p.get('start_date') != start or p.get('end_date') != end or p.get('end_date_inclusive') is not True:
        raise ValueError('Manifest reporting period does not match the selected Monday-Sunday week')
    ids = [s['site_id'] for s in manifest['sites']]
    if len(ids) != len(set(ids)) or set(ids) != {s['id'] for s in config['sites']}:
        raise ValueError('Manifest must contain exactly one entry for every configured site')
    inputs = {}
    for entry in manifest['sites']:
        ident = entry['site_id']
        if entry['status'] not in SUCCESS | {'not_exported'}:
            raise ValueError(f'Unknown export status for {ident}')
        if entry['status'] == 'not_exported':
            if entry.get('raw_file') is not None:
                raise ValueError(f'not_exported site has a raw_file: {ident}')
            if (root/canonical_raw(ident,start)).exists():
                raise ValueError(f'Unregistered raw file exists for {ident}; import it before calculating')
            inputs[ident] = (entry, [], [])
            continue
        if entry.get('raw_file') != canonical_raw(ident, start):
            raise ValueError(f'Noncanonical raw path for {ident}')
        file = root/entry['raw_file']
        blob = file.read_bytes()
        if checksum(blob) != entry.get('sha256') or len(blob) != entry.get('size_bytes'):
            raise ValueError(f'CSV checksum/size mismatch: {ident}')
        headers, rows = parse_csv(blob)
        if len(rows) != entry.get('row_count'):
            raise ValueError(f'CSV row count mismatch: {ident}')
        if bool(rows) != (entry['status'] == 'downloaded'):
            raise ValueError(f'CSV export status disagrees with its records: {ident}')
        inputs[ident] = (entry, headers, rows)
    return config, manifest, inputs


def normalize(value):
    return re.sub('[^a-z0-9]', '', value.lower())


def group_lines(site, rows):
    """Assign every row once; retain unknown device names as separate flagged lines."""
    definitions = [dict(l) for l in site['lines']]
    by_name = {normalize(l['name']): l['device_id'] for l in definitions}
    grouped = {l['device_id']: [] for l in definitions}
    aliases = site.get('aliases', {})
    unknown = {}
    for row in rows:
        raw_name = row['device_name']
        mapped = aliases.get(raw_name, raw_name)
        if site.get('strip_device_suffix_regex'):
            mapped = re.sub(site['strip_device_suffix_regex'], '', mapped)
        ident = by_name.get(normalize(mapped))
        if ident is None:
            ident = 'unmapped:'+raw_name
            if ident not in unknown:
                unknown[ident] = {'device_id': None, 'name': raw_name, 'key': ident}
                grouped[ident] = []
        grouped[ident].append(row)
    definitions += [unknown[k] for k in sorted(unknown)]
    if sum(map(len, grouped.values())) != len(rows):
        raise ValueError('Row assignment lost or duplicated records')
    return [(l, grouped[l.get('key',l['device_id'])]) for l in definitions]


def field_sum(rows, headers, field):
    """Sum numeric CSV cells; missing/all-blank buckets stay null, never zero."""
    result = {'field':field, 'value':None, 'numeric_cells':0, 'blank_cells':len(rows), 'flags':[]}
    if not field:
        result['flags'] = ['field_not_configured']
        return result
    if field not in headers:
        result['flags'] = ['column_missing']
        return result
    if not rows:
        result['flags'] = ['no_records']
        return result
    numbers = []
    for index, row in enumerate(rows, 2):
        raw = row.get(field,'').strip()
        if not raw:
            continue
        try:
            number = float(raw)
        except ValueError as exc:
            raise ValueError(f'Invalid numeric cell in {field}, group record {index}: {raw!r}') from exc
        if not math.isfinite(number):
            raise ValueError(f'Non-finite numeric value in {field}, group record {index}')
        numbers.append(number)
    result.update(value=math.fsum(numbers) if numbers else None, numeric_cells=len(numbers), blank_cells=len(rows)-len(numbers))
    if not numbers:
        result['flags'].append('all_blank')
    elif len(numbers) < len(rows):
        result['flags'].append('reported_cells_only')
    if any(v < 0 for v in numbers):
        result['flags'].append('negative_values_present')
    return result


def metric(rows, headers, fields, unit):
    fields = fields or {}
    stats = {name:field_sum(rows,headers,fields.get(name+'_field')) for name in ('usage','actualized','projected')}
    u,a,p = [stats[n]['value'] for n in ('usage','actualized','projected')]
    denominator = u+a if u is not None and u > 0 and a is not None and u+a > 0 else None
    def percentage(value, base):
        return value/base*100 if value is not None and base is not None and base > 0 else None
    flags = sorted({name+':'+flag for name,s in stats.items() for flag in s['flags']})
    if u is None or u <= 0:
        flags.append('no_positive_usage_denominator')
    if a is None:
        flags.append('reference_baseline_unavailable_without_actualized')
    return {'unit':unit, 'usage':u, 'actualized':a, 'projected':p,
            'reference_baseline':denominator,
            'actualized_reference_pct':percentage(a,denominator),
            'projected_reference_pct':percentage(p,denominator),
            'combined_reference_pct':percentage(a+p,denominator) if a is not None and p is not None else None,
            'actualized_reported_usage_pct':percentage(a,u),
            'projected_reported_usage_pct':percentage(p,u),
            'fields':stats, 'flags':flags}


def links(site, start, device_id=None):
    start, end, _ = period(start)
    params = {'from':start,'to':end}
    if device_id:
        params['devices'] = str(device_id)
    return {name:site.get('insights_'+name+'_url')+'?'+urlencode(params) if site.get('insights_'+name+'_url') else None for name in ('home','summary')}


def record(site, start, entry, headers, rows, config, line=None):
    metrics = {'time':metric(rows,headers,config['time_fields'],'seconds'),
               'caustic':metric(rows,headers,site.get('caustic'),'liters')}
    numeric = [metrics[m][k] for m in METRICS for k in ('actualized','projected')]
    if entry['status'] == 'not_exported':
        state = 'not_exported'
    elif not rows:
        state = 'no_records'
    elif any(v is not None and v > 0 for v in numeric):
        state = 'savings_reported'
    elif all(v is not None and v == 0 for v in numeric):
        state = 'zero_reported'
    else:
        state = 'partial_or_unknown'
    flags = []
    if not site.get('caustic'):
        flags.append('caustic_mapping_unconfirmed')
    if not entry.get('reporting_timezone'):
        flags.append('reporting_timezone_not_recorded')
    if line and line.get('key','').startswith('unmapped:'):
        flags.append('unmapped_csv_device_retained')
    duplicates = len(rows)-len({tuple(sorted(r.items())) for r in rows})
    if duplicates:
        flags.append('duplicate_csv_rows_retained_for_review')
    result = {'site_id':site['id'],'site_name':site['name'],'zone':site['zone'],
              'export_status':entry['status'],'export_reason':entry.get('reason'), 'state':state,
              'row_count':len(rows),'duplicate_row_count':duplicates,
              'csv_device_names':sorted({r['device_name'] for r in rows}),
              'source_file':entry.get('raw_file'),'source_sha256':entry.get('sha256'),
              'insights_links':links(site,start,line.get('device_id') if line else None),
              'metrics':metrics,'flags':flags}
    if line:
        result.update(line_name=line['name'],device_id=line['device_id'],line_key=line.get('key',line['device_id']))
    return result


def aggregate(sites, kind):
    values = [s['metrics'][kind] for s in sites]
    result = {'unit':'seconds' if kind=='time' else 'liters'}
    for name in ('usage','actualized','projected'):
        present = [m[name] for m in values if m[name] is not None]
        result[name] = {'reported_sum':math.fsum(present) if present else None,
                        'contributing_sites':sum(m[name] is not None for m in values),
                        'missing_sites':sum(m[name] is None for m in values),
                        'quality':'reported_numeric_cells_only'}
    # Use one common cohort for both percentages; never divide by another cohort.
    cohort = [s for s in sites if all(s['metrics'][kind][k] is not None for k in ('usage','actualized','projected')) and s['metrics'][kind]['usage']>0 and s['metrics'][kind]['reference_baseline'] is not None]
    u,a,p = [math.fsum(s['metrics'][kind][k] for s in cohort) for k in ('usage','actualized','projected')]
    result['comparable_percentages'] = {
        'site_ids':[s['site_id'] for s in cohort], 'contributing_sites':len(cohort),'excluded_sites':len(sites)-len(cohort),
        'usage':u if cohort else None,'actualized':a if cohort else None,'projected':p if cohort else None,
        'reference_baseline':u+a if cohort else None,
        'actualized_reference_pct':a/(u+a)*100 if cohort else None,
        'projected_reference_pct':p/(u+a)*100 if cohort else None,
        'combined_reference_pct':(a+p)/(u+a)*100 if cohort else None,
        'actualized_reported_usage_pct':a/u*100 if cohort else None,
        'projected_reported_usage_pct':p/u*100 if cohort else None}
    return result


def flatten(record):
    fields = {k:record.get(k) for k in ('site_id','site_name','zone','device_id','line_name','line_key','export_status','export_reason','state','row_count','duplicate_row_count','source_file','source_sha256')}
    fields.update(insights_home_url=record['insights_links']['home'], insights_summary_url=record['insights_links']['summary'])
    for kind in METRICS:
        m = record['metrics'][kind]
        for key in ('unit','usage','actualized','projected','reference_baseline','actualized_reference_pct','projected_reference_pct','combined_reference_pct','actualized_reported_usage_pct','projected_reported_usage_pct'):
            fields[kind+'_'+key] = m[key]
        fields[kind+'_flags'] = json.dumps(m['flags'],ensure_ascii=False)
    fields.update(flags=json.dumps(record['flags']),csv_device_names=json.dumps(record['csv_device_names'],ensure_ascii=False))
    return fields


def write_csv(path, records, columns=None):
    columns = columns or (list(records[0]) if records else None)
    if not columns:
        raise ValueError('An empty output CSV needs an explicit column schema')
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('w',encoding='utf-8',newline='') as handle:
        writer=csv.DictWriter(handle,fieldnames=columns,lineterminator='\n')
        writer.writeheader()
        writer.writerows(records)


def calculate(root, start):
    config, manifest, inputs = load_week(root,start)
    _, _, key = period(start)
    site_results, line_results = [], []
    for site in config['sites']:
        entry, headers, rows = inputs[site['id']]
        site_result = record(site,start,entry,headers,rows,config)
        site_results.append(site_result)
        lines = [record(site,start,entry,headers,subset,config,line) for line,subset in group_lines(site,rows)]
        line_results.extend(lines)
    output = {'schema_version':1,'algorithm_version':ALGORITHM_VERSION,'reporting_period':manifest['reporting_period'],
              'calculation_input_policy':'Numeric calculations use only numeric cells in the selected manifest CSV files. Configuration supplies metadata and field names, never savings values.',
              'missing_value_policy':'Null means no reported numeric value; CSV writes an empty cell. No zero imputation. Reported sums ignore blank cells and flag sparse fields.',
              'line_csv_policy':'Only lines with source records appear in line CSVs. Sites with no line records receive header-only CSVs. JSON retains the full catalogue with explicit no-record states.',
              'source_manifest':f'manifests/{key}.json','manifest_sha256':checksum((root/'manifests'/f'{key}.json').read_bytes()),
              'config_sha256':checksum((root/'config/sites.json').read_bytes()),
              'source_code_sha256':checksum(Path(__file__).read_bytes()),
              'totals':{kind:aggregate(site_results,kind) for kind in METRICS},
              'site_status_counts':dict(Counter(s['export_status'] for s in site_results)),
              'sites':site_results,'lines':line_results}
    dest=root/'data/processed/_weekly'/start[:4]
    write_json(dest/f'abi__{key}__savings.json',output)
    columns=list(flatten(site_results[0]))
    write_csv(dest/f'abi__{key}__line-savings.csv',[flatten(l) for l in line_results if l['row_count']>0],columns)
    write_csv(dest/f'abi__{key}__site-savings.csv',[flatten(s) for s in site_results])
    for site in config['sites']:
        lines=[flatten(l) for l in line_results if l['site_id']==site['id'] and l['row_count']>0]
        path=root/'data/processed'/site['id']/start[:4]/f'{site["id"]}__{key}__line-savings.csv'
        write_csv(path,lines,columns)
    return output


def refresh_summary(manifest):
    sites=manifest['sites']
    counts=Counter(s['status'] for s in sites)
    manifest['summary']={'expected_sites':len(sites),'copied_csv_files':sum(s['status'] in SUCCESS for s in sites),
        'downloaded_with_records':counts['downloaded'],'empty_exports':counts['empty_export'],
        'not_exported':counts['not_exported'],'total_csv_records':sum(s.get('row_count') or 0 for s in sites)}


def init_week(root, start):
    config=load_config(root)
    start,end,key=period(start)
    path=root/'manifests'/f'{key}.json'
    if path.exists():
        raise ValueError(f'Manifest already exists: {path}')
    sites=[]
    for site in config['sites']:
        sites.append({'site_id':site['id'],'site_name':site['name'],'zone':site['zone'],
                      'status':'not_exported','reason':'not_collected','raw_file':None,'sha256':None,
                      'row_count':None,'size_bytes':None,'reporting_timezone':None,'exported_at_utc':None})
    manifest={'schema_version':1,'organization':'AB InBev','dataset':'Insights Summary raw exports',
              'reporting_period':{'start_date':start,'end_date':end,'end_date_inclusive':True,'week_starts_on':'Monday',
                                  'date_selection_basis':'Collector must select these dates in Insights; CSV record extrema do not prove the selected filter.'},
              'sites':sites}
    refresh_summary(manifest)
    write_json(path,manifest)
    return path


def import_export(root, start, ident, source, reporting_timezone=None, exported_at=None, replace=False):
    config=load_config(root)
    site=next((s for s in config['sites'] if s['id']==ident),None)
    if not site:
        raise ValueError(f'Unknown site: {ident}')
    _,_,key=period(start)
    path=root/'manifests'/f'{key}.json'
    if not path.exists():
        raise ValueError('Run init-week first')
    manifest=read_json(path)
    if manifest['reporting_period']['start_date'] != start or manifest['reporting_period']['end_date'] != period(start)[1]:
        raise ValueError('Manifest period mismatch')
    matching=[s for s in manifest['sites'] if s['site_id']==ident]
    if len(matching)!=1:
        raise ValueError('Manifest must contain exactly one entry for the selected site')
    if exported_at:
        parsed=datetime.fromisoformat(exported_at.replace('Z','+00:00'))
        if parsed.utcoffset() != timedelta(0):
            raise ValueError('exported-at must include UTC (Z or +00:00)')
    blob=source.read_bytes()
    headers,rows=parse_csv(blob)
    dest=root/canonical_raw(ident,start)
    if dest.exists() and dest.read_bytes()!=blob and not replace:
        raise ValueError('Different CSV already exists; use --replace only for an intentional correction')
    entry=matching[0]
    if dest.exists() and dest.read_bytes()==blob and entry.get('sha256')==checksum(blob) and not reporting_timezone and not exported_at:
        return dest
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_bytes(blob)
    entry.update(status='downloaded' if rows else 'empty_export',reason=None if rows else 'Header-only export',
                 raw_file=canonical_raw(ident,start),sha256=checksum(blob),size_bytes=len(blob),row_count=len(rows),column_count=len(headers),
                 source_download_filename=source.name,exported_at_utc=exported_at,
                 reporting_timezone=reporting_timezone,
                 imported_at_utc=datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z'),
                 source_url=links(site,start)['summary'],selected_filters={'devices':'all','other_filters':None},
                 filter_evidence='Import command convention; collector must confirm all-device filters. Not independently encoded in CSV.')
    refresh_summary(manifest)
    write_json(path,manifest)
    return dest


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=REPO_ROOT,help='Repository root; defaults to the parent of scripts/')
    sub=parser.add_subparsers(dest='command',required=True)
    for name in ('init-week','import','validate','calculate'):
        p=sub.add_parser(name)
        p.add_argument('--week-start',required=True,help='Monday, YYYY-MM-DD')
        if name=='import':
            p.add_argument('--site',required=True)
            p.add_argument('--csv',type=Path,required=True)
            p.add_argument('--reporting-timezone',help='Timezone recorded from Insights; omit if unknown')
            p.add_argument('--exported-at',help='Actual export timestamp in UTC, when known; not inferred from file mtime')
            p.add_argument('--replace',action='store_true',help='Intentionally replace the canonical raw export and update its manifest')
    args=parser.parse_args(argv)
    root=args.root.resolve()
    try:
        if args.command=='init-week':
            print(init_week(root,args.week_start))
        elif args.command=='import':
            print(import_export(root,args.week_start,args.site,args.csv,args.reporting_timezone,args.exported_at,args.replace))
        elif args.command=='validate':
            _,manifest,_=load_week(root,args.week_start)
            print(json.dumps({'valid':True,'week_start':args.week_start,'sites':len(manifest['sites']),'csv_files':sum(s['status'] in SUCCESS for s in manifest['sites'])}))
        else:
            result=calculate(root,args.week_start)
            print(json.dumps({'week_start':args.week_start,'sites':len(result['sites']),'line_rows':len(result['lines']),
                              'csv_line_rows':sum(l['row_count']>0 for l in result['lines']),
                              'input_csv_files':sum(s['export_status'] in SUCCESS for s in result['sites']),
                              'output_directory':str(root/'data/processed/_weekly'/args.week_start[:4])}))
    except (ValueError,KeyError,OSError,csv.Error,json.JSONDecodeError) as exc:
        parser.exit(1,f'Error: {exc}\n')


if __name__=='__main__':
    main()
