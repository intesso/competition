#!/usr/bin/env python3
# Builds the files of the example event in examples/example-cup: a small competition with invented rules, clubs
# and persons. Run it again after changing the definitions below; the folder is an event package (unzipped).
#
#   python3 examples/build-example.py
import csv, io, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'example-cup')

def uid(kind, n):
    return 'e%07d-0000-4000-8000-%012d' % (kind, n)

def write(path, text):
    full = os.path.join(OUT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w', encoding='utf-8', newline='') as f:
        f.write(text)

def to_csv(header, rows):
    out = io.StringIO()
    w = csv.writer(out, lineterminator='\r\n')
    w.writerow(header)
    w.writerows(rows)
    return out.getvalue()

TOURNAMENT = 'Example Cup 2027'
RULESET = {'rulesetName': 'Example Rules', 'rulesetVersion': '2027'}

# ---------- ruleset ----------
SPEED, FREESTYLE = uid(1, 1), uid(1, 2)
judging_rules = [
    [SPEED, 'exampleSpeed', 'Counted discipline: three judges count the jumps'],
    [FREESTYLE, 'exampleFreestyle', 'Judged discipline: difficulty and presentation'],
]
# Id, judgingRuleId, judgingRuleName, criteriaName, criteriaDescription, criteriaWeight, subCriteriaName, subCriteriaDescription,
# subCriteriaWeight, subCriteriaValueType, from, to, step, criteriaUiLayout, subCriteriaUiPosition, Kontrollspalte,
# criteriaAggregation, criteriaTolerance, criteriaRounding, subCriteriaAggregation
criteria = [
    [uid(2, 1), SPEED, 'exampleSpeed', 'jumps', 'Jumps in the time of the discipline', 100, 'count', 'Number of jumps', 100, 'integer', 0, 500, 1, '1-3x1', 1, '', 'bandwidth', 2, 'ceil', 'sum'],
    [uid(2, 1), SPEED, 'exampleSpeed', 'jumps', 'Jumps in the time of the discipline', 100, 'falseStart', 'False start', -500, 'integer', 0, 2, 1, '1-3x1', 2, '', 'bandwidth', 2, 'ceil', 'sum'],
    [uid(2, 2), FREESTYLE, 'exampleFreestyle', 'difficulty', 'Difficulty of the elements', 60, 'basic', 'Basic elements', 100, 'integer', 0, 20, 1, '3x2', 1, '', 'average', '', 'decimal1', 'sum'],
    [uid(2, 2), FREESTYLE, 'exampleFreestyle', 'difficulty', 'Difficulty of the elements', 60, 'advanced', 'Advanced elements', 200, 'integer', 0, 20, 1, '3x2', 2, '', 'average', '', 'decimal1', 'sum'],
    [uid(2, 3), FREESTYLE, 'exampleFreestyle', 'presentation', 'Presentation', 40, 'rhythm', 'On the rhythm of the music', 100, 'integer', 0, 10, 1, '3x2', 1, '', 'average', '', 'decimal1', 'sum'],
    [uid(2, 3), FREESTYLE, 'exampleFreestyle', 'presentation', 'Presentation', 40, 'mistakes', 'Mistakes', -100, 'integer', 0, 10, 1, '3x2', 2, '', 'average', '', 'decimal1', 'sum'],
]
categories = []  # id, judgingRuleId, judgingRuleName, competition, group, level, type, discipline, categoryName, durationSeconds, sectionSeconds, soundFile, soundStartSeconds, rankingDirection, resultUnit, attributes
n = 0
for group in ['u15', 'open']:
    n += 1
    categories.append([uid(3, n), SPEED, 'exampleSpeed', 'example', group, 'all', 'speed', '30s', f'example-{group}-speed-30s', 30, '', '', '', 'desc', 'jumps', json.dumps({'ageClass': group})])
    n += 1
    categories.append([uid(3, n), FREESTYLE, 'exampleFreestyle', 'example', group, 'all', 'freestyle', 'single', f'example-{group}-freestyle-single', 75, '', '', '', 'desc', 'points', json.dumps({'ageClass': group})])
combinations = []  # combinationId, combinationName, categoryId, categoryName, categoryWeight
for i, group in enumerate(['u15', 'open']):
    for c in [c for c in categories if c[4] == group]:
        combinations.append([uid(4, i + 1), f'example-{group}-overall', c[0], c[8], 50])

write('ruleset/JudgingRule.csv', to_csv(['id', 'judgingRuleName', 'judgingRuleDescription'], judging_rules))
write('ruleset/Criteria.csv', to_csv(['Id', 'judgingRuleId', 'judgingRuleName', 'criteriaName', 'criteriaDescription', 'criteriaWeight', 'subCriteriaName', 'subCriteriaDescription', 'subCriteriaWeight', 'subCriteriaValueType', 'subCriteriaRangeFrom', 'subCriteriaRangeTo', 'subCriteriaStep', 'criteriaUiLayout', 'subCriteriaUiPosition', 'Kontrollspalte', 'criteriaAggregation', 'criteriaTolerance', 'criteriaRounding', 'subCriteriaAggregation'], criteria))
write('ruleset/Category.csv', to_csv(['id', 'judgingRuleId', 'judgingRuleName', 'competition', 'group', 'level', 'type', 'discipline', 'categoryName', 'durationSeconds', 'sectionSeconds', 'soundFile', 'soundStartSeconds', 'rankingDirection', 'resultUnit', 'attributes'], categories))
write('ruleset/Combination.csv', to_csv(['combinationId', 'combinationName', 'categoryId', 'categoryName', 'categoryWeight'], combinations))

names = {c[8]: f"{'U15' if c[4] == 'u15' else 'Open'} {'Speed 30 s' if c[6] == 'speed' else 'Freestyle'}" for c in categories}
columns = ['performerNumber', 'performerName', 'clubName', 'categoryPoint', 'categoryRank']
report = {
    'reportAttributes': {'categoryName': 'Category', 'clubName': 'Club', 'performerName': 'Athlete', 'combinationName': 'Combination', 'performerNumber': 'No.', 'combinationRankPoints': 'Rank points TOTAL', 'combinationRank': 'Final rank', 'categoryRank': 'Rank', 'categoryRankPoints': 'Rank points', 'categoryPoint': 'Points'},
    'criteriaNames': {'jumps': 'Jumps', 'difficulty': 'Difficulty', 'presentation': 'Presentation'},
    'categoryTitles': names,
    'categoryNames': names,
    'combinationNames': {'example-u15-overall': 'U15 Overall', 'example-open-overall': 'Open Overall'},
    'categoryOrder': {name: {column: i for i, column in enumerate(columns)} for name in names},
    'combinationOrder': {f'example-{g}-overall': {'performerNumber': 0, 'performerName': 1, 'clubName': 2, f'example-{g}-speed-30s': 3, f'example-{g}-freestyle-single': 4, 'combinationRankPoints': 5, 'combinationRank': 6} for g in ['u15', 'open']},
    # equal overall ranks: the freestyle decides, then the speed
    'combinationPriority': {f'example-{g}-overall': {f'example-{g}-freestyle-single': 0, f'example-{g}-speed-30s': 1} for g in ['u15', 'open']},
    'combinationMixed': {},
}
write('ruleset/reportDefinitions.json', json.dumps(report, indent=2) + '\n')

# ---------- plan: invented clubs, athletes and judges ----------
athletes = {
    'u15': [('Ada Example', 'Example Club One', 11), ('Bo Example', 'Example Club Two', 12), ('Cy Example', 'Example Club One', 13), ('Di Example', 'Example Club Three', 14)],
    'open': [('Eli Example', 'Example Club Two', 21), ('Fay Example', 'Example Club Three', 22), ('Gus Example', 'Example Club One', 23), ('Hal Example', 'Example Club Two', 24)],
}
speed_judges = [[('J1', 'Judge Alpha'), ('J2', 'Judge Beta'), ('J3', 'Judge Gamma')], [('J4', 'Judge Delta'), ('J5', 'Judge Epsilon'), ('J6', 'Judge Zeta')]]
freestyle_judges = [('J1', 'Judge Alpha', 'difficulty'), ('J2', 'Judge Beta', 'difficulty'), ('J3', 'Judge Gamma', 'presentation'), ('J4', 'Judge Delta', 'presentation')]
plan = []
slot = 0
for group in ['u15', 'open']:
    category = f'example-{group}-speed-30s'
    for pair in range(0, 4, 2):
        slot += 1
        for field in range(2):
            name, club, number = athletes[group][pair + field]
            for device, judge in speed_judges[field]:
                plan.append([TOURNAMENT, slot, f'F{field + 1}', category, name, number, club, f'{category}-{name}', device, judge, 'jumps'])
for group in ['u15', 'open']:
    category = f'example-{group}-freestyle-single'
    for name, club, number in athletes[group]:
        slot += 1
        for device, judge, criteria_name in freestyle_judges:
            plan.append([TOURNAMENT, slot, 'F1', category, name, number, club, f'{category}-{name}', device, judge, criteria_name])
write('plan/Tournament.csv', to_csv(['tournamentName', 'slotNumber', 'locationName', 'categoryName', 'performerName', 'performerNumber', 'clubName', 'performanceName', 'judgeDevice', 'judgeName', 'criteriaName'], plan))

# ---------- records ----------
records = [
    [uid(5, 1), 'example-u15-speed-30s', 'Speed 30 s', 'U15', '', 88, 'jumps', 'Ida Example', 'Example Club Three', 'Ida Example', 'Example Cup 2025'],
    [uid(5, 2), 'example-open-speed-30s', 'Speed 30 s', 'Open', '', 104, 'jumps', 'Jo Example', 'Example Club One', 'Jo Example', 'Example Cup 2026'],
]
write('records/Example Cup records.csv', to_csv(['id', 'categoryName', 'recordName', 'recordGroup', 'recordCondition', 'recordValue', 'recordUnit', 'teamName', 'clubName', 'athletes', 'eventName'], records))

# ---------- displays ----------
write('displays.json', json.dumps({'displays': [{'displayKey': '1', 'displayName': 'Hall', 'locations': ['F1', 'F2']}], 'screens': {'exampleSpeed': 'speed', 'exampleFreestyle': 'total'}}, indent=2) + '\n')

# ---------- tests per category: what the judges enter and what has to come out ----------
tests = []  # test, categoryName, judgeId, criteriaName, subCriteriaName, value, expectedCategoryPoint, expectedCriteriaPoint
def speed_test(name, category, counts, expected, false_starts=(0, 0, 0)):
    for i, count in enumerate(counts):
        tests.append([name, category, f'J{i + 1}', 'jumps', 'count', count, expected if i == 0 else '', expected if i == 0 else ''])
        tests.append([name, category, f'J{i + 1}', 'jumps', 'falseStart', false_starts[i], '', ''])
# three judges count the same
speed_test('speed: all judges agree', 'example-u15-speed-30s', (80, 80, 80), 80)
# within the tolerance of 2: the average, rounded up
speed_test('speed: within the tolerance, rounded up', 'example-u15-speed-30s', (80, 81, 82), 81)
# two judges count the same: their count is taken, the third does not pull it up
speed_test('speed: two judges agree, their count is taken', 'example-open-speed-30s', (80, 80, 81), 80)
# all within the tolerance and no two the same: average 91.33, rounded up
speed_test('speed: an average with decimals is rounded up', 'example-open-speed-30s', (90, 91, 93), 92)
# one judge is further away than the tolerance: the two close ones count
speed_test('speed: one judge far away is dropped', 'example-open-speed-30s', (90, 91, 99), 91)
# a false start costs 5 jumps
speed_test('speed: a false start costs five jumps', 'example-u15-speed-30s', (80, 80, 80), 75, (1, 1, 1))
# freestyle: difficulty = basic + 2 x advanced per judge, averaged; presentation = rhythm - mistakes per judge, averaged
# category = 60 % difficulty + 40 % presentation
def freestyle_test(name, category, difficulty, presentation, expected_difficulty, expected_presentation, expected):
    first = True
    for i, (basic, advanced) in enumerate(difficulty):
        tests.append([name, category, f'J{i + 1}', 'difficulty', 'basic', basic, expected if first else '', expected_difficulty if first else ''])
        tests.append([name, category, f'J{i + 1}', 'difficulty', 'advanced', advanced, '', ''])
        first = False
    first = True
    for i, (rhythm, mistakes) in enumerate(presentation):
        tests.append([name, category, f'J{i + 3}', 'presentation', 'rhythm', rhythm, '', expected_presentation if first else ''])
        tests.append([name, category, f'J{i + 3}', 'presentation', 'mistakes', mistakes, '', ''])
        first = False
# J1: 10 + 2*5 = 20, J2: 12 + 2*5 = 22 -> 21; J3: 8 - 1 = 7, J4: 9 - 0 = 9 -> 8; 0.6*21 + 0.4*8 = 15.8
freestyle_test('freestyle: weighted difficulty and presentation', 'example-u15-freestyle-single', [(10, 5), (12, 5)], [(8, 1), (9, 0)], 21, 8, 15.8)
# J1: 20, J2: 21 -> 20.5; J3: 10, J4: 9 -> 9.5; 0.6*20.5 + 0.4*9.5 = 16.1
freestyle_test('freestyle: half points', 'example-open-freestyle-single', [(10, 5), (11, 5)], [(10, 0), (9, 0)], 20.5, 9.5, 16.1)
write('tests/cases.csv', to_csv(['test', 'categoryName', 'judgeId', 'criteriaName', 'subCriteriaName', 'value', 'expectedCategoryPoint', 'expectedCriteriaPoint'], tests))

# ---------- manifest ----------
manifest = {
    'format': 'competition-event-package',
    'formatVersion': 1,
    'exportedAt': '2026-11-29T00:00:00.000Z',
    'tournament': {'tournamentName': TOURNAMENT, 'competition': 'example', 'tournamentStartTime': '2027-01-16T08:00:00.000Z', 'tournamentEndTime': '2027-01-16T17:00:00.000Z'},
    'organiser': {'organisationName': 'Example Federation', 'organisationKind': 'federation'},
    'host': {'organisationName': 'Example Club One', 'organisationKind': 'club'},
    'ruleset': RULESET,
    'recordLists': [{'file': 'records/Example Cup records.csv', 'recordListName': 'Example Cup records', 'recordLabel': 'Cup-Rekord', 'records': len(records)}],
    'music': [],
    'contents': {'performances': len({row[7] for row in plan}), 'rawPoints': 0, 'categoriesWithRanks': 0, 'soundFiles': 0},
}
write('package.json', json.dumps(manifest, indent=2) + '\n')
print('written:', OUT, '|', len(categories), 'categories,', manifest['contents']['performances'], 'performances,', len({t[0] for t in tests}), 'tests')
