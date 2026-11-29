import { csvCell, optionalInteger, optionalNumber, requiredNumber, toCsv } from './csv'

describe('csv cells', () => {
  test('cells with a comma, a quote or a line break are quoted', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('a, b')).toBe('"a, b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell(null)).toBe('')
    expect(toCsv(['a', 'b'], [[1, 'x\ny']])).toBe('a,b\r\n1,"x\ny"\r\n')
  })

  test('numbers are read, an empty cell is no number', () => {
    expect(optionalNumber('100', 'w')).toBe(100)
    expect(optionalNumber(' 0.5 ', 'w')).toBe(0.5)
    expect(optionalNumber('-3', 'w')).toBe(-3)
    expect(optionalNumber('', 'w')).toBeNull()
    expect(optionalNumber(undefined, 'w')).toBeNull()
    expect(optionalInteger('10.7', 'w')).toBe(10)
    expect(optionalInteger('', 'w')).toBeNull()
    expect(requiredNumber('60', 'w')).toBe(60)
  })

  test('text that is not a number is an error and never NaN', () => {
    expect(() => optionalNumber('not a number', 'Criteria.csv speed criteriaWeight')).toThrow('Criteria.csv speed criteriaWeight: "not a number" is not a number')
    expect(() => optionalNumber('1,5', 'w')).toThrow('is not a number')
    expect(() => optionalNumber('100%', 'w')).toThrow('is not a number')
    expect(() => optionalNumber('NaN', 'w')).toThrow('is not a number')
    expect(() => optionalNumber('Infinity', 'w')).toThrow('is not a number')
    expect(() => requiredNumber('', 'Combination.csv overall categoryWeight')).toThrow('Combination.csv overall categoryWeight: the number is missing')
  })
})
