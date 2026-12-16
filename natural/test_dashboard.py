import json
import unittest
from unittest.mock import patch

from charting import definitions
from planner import compile_plan, suggest


class DashboardTest(unittest.TestCase):
    def setUp(self):
        self.rows = [dict(month='Jan', amount=12)]
        kinds = ['kpi']*8 + ['donut','line','table','grouped','table','table']
        self.items = [dict(kind=k, title=k, dimensions=[] if k=='kpi' else ['month'],
                           measures=[dict(field='amount', aggregation='Sum', label='Total')])
                      for k in kinds]

    @patch('planner.requests.post')
    def test_design_to_sheet(self, post):
        plan = dict(appName='Demo', sheets=[dict(name='Summary', charts=self.items)])
        post.return_value.status_code = 200
        post.return_value.json.return_value = dict(output=[dict(content=[
            dict(type='output_text', text=json.dumps(plan))])])
        design = suggest(dict(apiKey='mock', rows=self.rows, prompt='', layout='dashboard',
                              structured=False))
        self.assertIn('14 charts', post.call_args.kwargs['json']['instructions'])
        self.assertEqual(design['layout'], 'dashboard')
        if 'charts' in design:
            sheet, charts = definitions(dict(rows=self.rows, **design))
        else:
            (sheet, charts), = compile_plan(self.rows, design)
        self.assertEqual([c['name'] for c in sheet['cells']], [c['qInfo']['qId'] for c in charts])
        self.assertEqual([c['colspan'] for c in sheet['cells']], [6]*4+[3]*4+[12]*6)
        area = set()
        for cell in sheet['cells']:
            for x in range(cell['col'],cell['col']+cell['colspan']):
                for y in range(cell['row'],cell['row']+cell['rowspan']):
                    self.assertNotIn((x,y), area)
                    area.add((x,y))
        self.assertEqual(area, {(x,y) for x in range(sheet['columns']) for y in range(sheet['rows'])})

    def test_incomplete_dashboard_and_standard(self):
        plan = dict(appName='Test', sheets=[dict(name='Test', charts=self.items[:2])])
        with self.assertRaises(ValueError):
            compile_plan(self.rows, dict(layout='dashboard', **plan))
        (sheet, _), = compile_plan(self.rows, plan)
        self.assertEqual([c['colspan'] for c in sheet['cells']], [18,18])
