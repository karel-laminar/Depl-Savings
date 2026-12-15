import csv
import hashlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import savings


class CalculationTests(unittest.TestCase):
    fields={'usage_field':'u','actualized_field':'a','projected_field':'p'}

    def metric(self, rows, headers=('u','a','p')):
        return savings.metric(rows,list(headers),self.fields,'seconds')

    def test_reference_and_reported_denominators_are_distinct(self):
        m=self.metric([{'u':'100','a':'20','p':'10'}])
        self.assertAlmostEqual(m['actualized_reference_pct'],20/120*100)
        self.assertAlmostEqual(m['projected_reference_pct'],10/120*100)
        self.assertEqual(m['actualized_reported_usage_pct'],20)
        self.assertEqual(m['projected_reported_usage_pct'],10)

    def test_missing_column_is_not_zero(self):
        m=self.metric([{'u':'100','p':'10'}],('u','p'))
        self.assertIsNone(m['actualized'])
        self.assertIsNone(m['reference_baseline'])
        self.assertIsNone(m['projected_reference_pct'])
        self.assertEqual(m['projected_reported_usage_pct'],10)

    def test_all_blank_is_unknown(self):
        m=self.metric([{'u':'100','a':'','p':''}])
        self.assertIsNone(m['actualized'])
        self.assertIsNone(m['projected'])
        self.assertIn('actualized:all_blank',m['flags'])

    def test_explicit_zero_remains_zero(self):
        m=self.metric([{'u':'100','a':'0','p':'0'}])
        self.assertEqual(m['actualized_reference_pct'],0)
        self.assertEqual(m['projected_reference_pct'],0)

    def test_zero_usage_does_not_create_a_hundred_percent(self):
        m=self.metric([{'u':'0','a':'10','p':'3'}])
        self.assertIsNone(m['actualized_reference_pct'])
        self.assertIsNone(m['projected_reported_usage_pct'])

    def test_empty_export_is_unknown(self):
        self.assertIsNone(self.metric([])['actualized'])

    def test_sparse_sums_are_flagged(self):
        m=self.metric([{'u':'100','a':'1.25','p':'2.75'},{'u':'50','a':'','p':''}])
        self.assertEqual(m['actualized'],1.25)
        self.assertEqual(m['fields']['actualized']['blank_cells'],1)
        self.assertIn('actualized:reported_cells_only',m['flags'])

    def test_invalid_numeric_values_fail(self):
        for value in ['not-a-number','NaN','inf']:
            with self.subTest(value=value), self.assertRaises(ValueError):
                self.metric([{'u':'100','a':value,'p':'1'}])

    def test_negative_cells_are_retained_and_flagged(self):
        m=self.metric([{'u':'100','a':'-1','p':'1'}])
        self.assertEqual(m['actualized'],-1)
        self.assertIn('actualized:negative_values_present',m['flags'])

    def test_no_configured_caustic_metric_is_unknown(self):
        m=savings.metric([{'some_caustic':'50'}],['some_caustic'],None,'liters')
        self.assertIsNone(m['actualized'])

    def test_percentages_are_ratio_of_sums_not_average(self):
        sites=[]
        for ident,u,a,p in [('one',100,20,10),('two',900,0,90)]:
            sites.append({'site_id':ident,'metrics':{'time':self.metric([{'u':str(u),'a':str(a),'p':str(p)}])}})
        totals=savings.aggregate(sites,'time')['comparable_percentages']
        self.assertAlmostEqual(totals['actualized_reference_pct'],20/1020*100)
        self.assertEqual(totals['contributing_sites'],2)

    def test_both_total_percentages_use_the_same_site_cohort(self):
        good={'site_id':'good','metrics':{'time':self.metric([{'u':'100','a':'10','p':'20'}])}}
        partial={'site_id':'partial','metrics':{'time':self.metric([{'u':'900','a':'10','p':''}])}}
        result=savings.aggregate([good,partial],'time')
        self.assertEqual(result['actualized']['reported_sum'],20)
        self.assertEqual(result['comparable_percentages']['site_ids'],['good'])
        self.assertAlmostEqual(result['comparable_percentages']['actualized_reference_pct'],10/110*100)

    def test_alias_and_dose_rows_are_assigned_once(self):
        config={'lines':[{'device_id':'1','name':'CIP One'}],'aliases':{'Alias':'CIP One'},'strip_device_suffix_regex':'-Dose$'}
        groups=savings.group_lines(config,[{'device_name':'Alias'},{'device_name':'CIP One-Dose'}])
        self.assertEqual(len(groups),1)
        self.assertEqual(len(groups[0][1]),2)

    def test_unmapped_device_is_retained(self):
        groups=savings.group_lines({'lines':[],'aliases':{}},[{'device_name':'New Line'}])
        self.assertEqual(groups[0][0]['name'],'New Line')
        self.assertIsNone(groups[0][0]['device_id'])
        self.assertEqual(len(groups[0][1]),1)

    def test_monday_and_year_boundary(self):
        self.assertEqual(savings.period('2026-12-28')[1],'2027-01-03')
        self.assertIn('/2026/',savings.canonical_raw('one','2026-12-28'))
        with self.assertRaises(ValueError):
            savings.period('2026-12-29')

    def test_malformed_csv_is_rejected(self):
        for blob in [b'device_name,x,x\nA,1,2\n', b'device_name,x\nA,1,extra\n', b'device_name,x\nA\n']:
            with self.subTest(blob=blob), self.assertRaises(ValueError):
                savings.parse_csv(blob)


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=Path(self.temp.name)/'checkout with spaces'
        (self.root/'config').mkdir(parents=True)
        self.config={'time_fields':CalculationTests.fields,'sites':[
            {'id':'test-site','name':'Test Site','zone':'TEST','lines':[{'device_id':'123','name':'CIP'}],
             'aliases':{},'caustic':None,'insights_home_url':'https://example.com/test','insights_summary_url':'https://example.com/test/summary'}]}
        savings.write_json(self.root/'config/sites.json',self.config)
        savings.init_week(self.root,'2026-12-14')
        self.source=Path(self.temp.name)/'original.csv'
        self.blob=b'device_name,u,a,p\r\nCIP,100,20,10\r\n'
        self.source.write_bytes(self.blob)

    def tearDown(self):
        self.temp.cleanup()

    def do_import(self,replace=False):
        return savings.import_export(self.root,'2026-12-14','test-site',self.source,replace=replace)

    def processed_lines(self, week='2026-12-14'):
        _,_,key=savings.period(week)
        path=self.root/'data/processed/test-site'/week[:4]/f'test-site__{key}__line-savings.csv'
        with path.open(encoding='utf-8',newline='') as handle:
            reader=csv.DictReader(handle)
            self.assertIn('time_actualized',reader.fieldnames)
            return list(reader)

    def test_import_preserves_bytes_and_checksum(self):
        path=self.do_import()
        self.assertEqual(path.read_bytes(),self.blob)
        config,manifest,inputs=savings.load_week(self.root,'2026-12-14')
        self.assertEqual(manifest['sites'][0]['sha256'],hashlib.sha256(self.blob).hexdigest())
        self.assertIsNone(manifest['sites'][0]['reporting_timezone'])

    def test_different_reimport_requires_replace(self):
        self.do_import()
        self.source.write_bytes(self.blob.replace(b'100',b'101'))
        with self.assertRaises(ValueError):self.do_import()
        self.do_import(replace=True)
        self.assertEqual(savings.load_week(self.root,'2026-12-14')[2]['test-site'][2][0]['u'],'101')

    def test_same_reimport_is_idempotent(self):
        self.do_import()
        manifest=self.root/'manifests/2026-12-14__2026-12-20.json'
        before=manifest.read_bytes()
        self.do_import()
        self.assertEqual(manifest.read_bytes(),before)

    def test_checksum_tampering_is_rejected(self):
        path=self.do_import()
        path.write_bytes(path.read_bytes()+b'\n')
        with self.assertRaisesRegex(ValueError,'checksum'):
            savings.load_week(self.root,'2026-12-14')

    def test_manifest_cannot_escape_repository(self):
        self.do_import()
        path=self.root/'manifests/2026-12-14__2026-12-20.json'
        manifest=savings.read_json(path)
        manifest['sites'][0]['raw_file']='../../private.csv'
        savings.write_json(path,manifest)
        with self.assertRaisesRegex(ValueError,'Noncanonical'):
            savings.load_week(self.root,'2026-12-14')

    def test_calculation_is_deterministic_and_leaves_raw_untouched(self):
        path=self.do_import()
        result=savings.calculate(self.root,'2026-12-14')
        output=self.root/'data/processed/_weekly/2026/abi__2026-12-14__2026-12-20__savings.json'
        first=output.read_bytes()
        savings.calculate(self.root,'2026-12-14')
        self.assertEqual(first,output.read_bytes())
        self.assertEqual(path.read_bytes(),self.blob)
        self.assertEqual(result['sites'][0]['metrics']['time']['actualized'],20)

    def test_new_week_does_not_reuse_old_values(self):
        self.do_import()
        savings.init_week(self.root,'2026-12-21')
        result=savings.calculate(self.root,'2026-12-21')
        self.assertIsNone(result['sites'][0]['metrics']['time']['actualized'])
        self.assertEqual(result['sites'][0]['export_status'],'not_exported')
        self.assertEqual(self.processed_lines('2026-12-21'),[])

    def test_unknown_devices_and_duplicate_rows_stay_visible(self):
        self.source.write_bytes(b'device_name,u,a,p\nNew CIP,1,0,1\nNew CIP,1,0,1\n')
        self.do_import()
        result=savings.calculate(self.root,'2026-12-14')
        self.assertEqual(result['sites'][0]['duplicate_row_count'],1)
        self.assertEqual(sum(l['row_count'] for l in result['lines']),2)
        self.assertIn('unmapped_csv_device_retained',result['lines'][-1]['flags'])

    def test_cli_works_outside_repository(self):
        self.do_import()
        completed=subprocess.run([sys.executable,str(ROOT/'scripts/savings.py'),'--root',str(self.root),'calculate','--week-start','2026-12-14'],cwd=self.temp.name,capture_output=True,text=True)
        self.assertEqual(completed.returncode,0,completed.stderr)

    def test_header_only_import_remains_empty(self):
        self.source.write_bytes(b'device_name,u,a,p\n')
        self.do_import()
        result=savings.calculate(self.root,'2026-12-14')
        self.assertEqual(result['sites'][0]['export_status'],'empty_export')
        self.assertIsNone(result['sites'][0]['metrics']['time']['usage'])
        self.assertEqual(self.processed_lines(),[])

    def test_line_without_records_is_omitted_from_csv_but_retained_in_json(self):
        self.config['sites'][0]['lines'].append({'device_id':'456','name':'No Records'})
        savings.write_json(self.root/'config/sites.json',self.config)
        self.do_import()
        result=savings.calculate(self.root,'2026-12-14')
        self.assertEqual([r['line_name'] for r in self.processed_lines()],['CIP'])
        missing=next(l for l in result['lines'] if l['line_name']=='No Records')
        self.assertEqual(missing['state'],'no_records')
        self.assertIsNone(missing['metrics']['time']['actualized'])

    def test_explicit_zero_savings_line_is_not_removed(self):
        self.source.write_bytes(b'device_name,u,a,p\nCIP,100,0,0\n')
        self.do_import()
        savings.calculate(self.root,'2026-12-14')
        rows=self.processed_lines()
        self.assertEqual(len(rows),1)
        self.assertEqual(float(rows[0]['time_actualized']),0)

    def test_recalculation_replaces_populated_output_with_header_only(self):
        self.do_import()
        savings.calculate(self.root,'2026-12-14')
        self.assertEqual(len(self.processed_lines()),1)
        self.source.write_bytes(b'device_name,u,a,p\n')
        self.do_import(replace=True)
        savings.calculate(self.root,'2026-12-14')
        self.assertEqual(self.processed_lines(),[])

    def test_home_values_and_old_outputs_are_not_inputs(self):
        self.do_import()
        savings.write_json(self.root/'home-values.json',{'actualized':9999999})
        first=savings.calculate(self.root,'2026-12-14')
        output=self.root/'data/processed/_weekly/2026/abi__2026-12-14__2026-12-20__savings.json'
        output.write_text('{"actualized":9999999}',encoding='utf-8')
        second=savings.calculate(self.root,'2026-12-14')
        self.assertEqual(first,second)
        self.assertEqual(second['sites'][0]['metrics']['time']['actualized'],20)

    def test_no_line_site_gets_header_only_processed_file(self):
        self.config['sites'][0]['lines']=[]
        savings.write_json(self.root/'config/sites.json',self.config)
        result=savings.calculate(self.root,'2026-12-14')
        self.assertEqual(result['lines'],[])
        file=self.root/'data/processed/test-site/2026/test-site__2026-12-14__2026-12-20__line-savings.csv'
        with file.open(encoding='utf-8',newline='') as handle:
            reader=csv.DictReader(handle)
            self.assertIn('time_actualized',reader.fieldnames)
            self.assertEqual(list(reader),[])


class RealDataTests(unittest.TestCase):
    def test_current_archive_integrity_and_all_rows_mapped(self):
        config,manifest,inputs=savings.load_week(ROOT,'2026-12-07')
        self.assertEqual(len(config['sites']),23)
        self.assertEqual(sum(len(x[2]) for x in inputs.values()),2705)
        for site in config['sites']:
            groups=savings.group_lines(site,inputs[site['id']][2])
            self.assertFalse(any(l.get('key','').startswith('unmapped:') for l,_ in groups),site['id'])

    def test_st_louis_amounts_reconcile_with_raw_csv(self):
        config,_,inputs=savings.load_week(ROOT,'2026-12-07')
        entry,headers,rows=inputs['st-louis']
        site=next(s for s in config['sites'] if s['id']=='st-louis')
        output=savings.record(site,'2026-12-07',entry,headers,rows,config)
        self.assertEqual(output['metrics']['time']['actualized'],68472)
        self.assertAlmostEqual(output['metrics']['time']['projected'],4245.722603486109)
        self.assertAlmostEqual(output['metrics']['caustic']['actualized'],36.221861272866214)

    def test_newlands_time_comes_from_csv_despite_no_home_time_reading(self):
        config,_,inputs=savings.load_week(ROOT,'2026-12-07')
        entry,headers,rows=inputs['newlands']
        site=next(s for s in config['sites'] if s['id']=='newlands')
        output=savings.record(site,'2026-12-07',entry,headers,rows,config)
        self.assertAlmostEqual(output['metrics']['time']['actualized'],57454.11351739476)
        self.assertIsNone(output['metrics']['caustic']['projected'])


if __name__=='__main__':
    unittest.main()
