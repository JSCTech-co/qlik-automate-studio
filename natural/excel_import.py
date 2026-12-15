"""Read workbook values locally; never execute formulas or macros."""
import base64
from datetime import date, datetime, time
from io import BytesIO
import math
from pathlib import Path
from zipfile import ZipFile, BadZipFile

MAX_FILE = 10 * 1024 * 1024

def scalar(value):
    if value is None: return ''
    if isinstance(value, (date, datetime, time)): return value.isoformat()
    if isinstance(value, bool): return 'TRUE' if value else 'FALSE'
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError('무한대 또는 NaN 값은 사용할 수 없습니다.')
    return value if isinstance(value, (str, int, float)) else str(value)

def convert(matrix, header_row):
    if not matrix: raise ValueError('선택한 시트가 비어 있습니다.')
    if not 1 <= header_row <= len(matrix): raise ValueError('열 제목 행 번호를 확인하세요.')
    headers = [str(scalar(v)).strip() for v in matrix[header_row-1]]
    while headers and not headers[-1]: headers.pop()
    if not headers or len(headers)>100: raise ValueError('제목 행에는 1~100개의 열이 필요합니다.')
    if any(not h for h in headers): raise ValueError('열 제목이 비어 있습니다. 병합되지 않은 제목 행을 선택하세요.')
    if len(set(headers)) != len(headers): raise ValueError('중복된 열 제목이 있습니다. 엑셀에서 고유한 이름으로 수정하세요.')
    if any('$(' in h or any(c in h for c in '[]\r\n') for h in headers):
        raise ValueError('열 제목에 대괄호·줄바꿈·변수 확장 구문을 사용할 수 없습니다.')
    result=[]
    for index, row in enumerate(matrix[header_row:],header_row+1):
        values=[scalar(v) for v in row]
        if all(v=='' for v in values): continue
        if any(v!='' for v in values[len(headers):]):
            raise ValueError(f'{index}행에 제목이 없는 열의 데이터가 있습니다. 제목 행을 확인하세요.')
        values=(values+['']*len(headers))[:len(headers)]
        if any(any(c in str(v) for c in ['\r','\n','[',']','$(']) for v in values):
            raise ValueError(f'{index}행에 인라인 로드가 지원하지 않는 줄바꿈·대괄호·변수 확장이 있습니다. 엑셀 값을 수정하세요.')
        result.append(dict(zip(headers,values)))
        if len(result)>10000: raise ValueError('데이터는 최대 10,000행까지 불러올 수 있습니다.')
    if not result: raise ValueError('제목 행 아래에 데이터가 없습니다.')
    return result

def import_excel(body):
    ext=Path(body.get('filename','')).suffix.lower()
    if ext not in ('.xlsx','.xls'): raise ValueError('.xlsx 또는 .xls 파일을 선택하세요.')
    try: data=base64.b64decode(body.get('data',''),validate=True)
    except Exception: raise ValueError('파일 전송 형식이 올바르지 않습니다.') from None
    if not data or len(data)>MAX_FILE: raise ValueError('엑셀 파일은 10MB 이하여야 합니다.')
    sheet=body.get('sheet')
    try: header=int(body.get('headerRow',1))
    except (ValueError,TypeError): raise ValueError('제목 행 번호는 정수여야 합니다.') from None
    if not 1<=header<=1000: raise ValueError('제목 행 번호는 1~1,000 사이여야 합니다.')
    if ext=='.xlsx':
        import openpyxl
        try:
            with ZipFile(BytesIO(data)) as archive:
                if sum(f.file_size for f in archive.infolist())>50*1024*1024:
                    raise ValueError('압축 해제한 엑셀 크기는 50MB 이하여야 합니다.')
            book=openpyxl.load_workbook(BytesIO(data),read_only=True,data_only=True,keep_links=False)
        except (BadZipFile, KeyError, OSError):
            raise ValueError('엑셀 파일을 읽지 못했습니다. 암호를 해제하고 .xlsx로 다시 저장하세요.') from None
        formulas=None
        try:
            if sheet is None: return {'sheets':book.sheetnames}
            if sheet not in book.sheetnames: raise ValueError('선택한 시트를 찾을 수 없습니다.')
            ws=book[sheet]
            if (ws.max_row or 0)>20000 or (ws.max_column or 0)>100:
                raise ValueError('시트 범위는 최대 20,000행·100열입니다. 불필요한 행·열을 제거하세요.')
            formulas=openpyxl.load_workbook(BytesIO(data),read_only=True,data_only=False,keep_links=False)
            matrix=[]
            for row_index, (row, source) in enumerate(zip(ws.iter_rows(),formulas[sheet].iter_rows()),1):
                if row_index>20000 or len(row)>100: raise ValueError('시트 범위는 최대 20,000행·100열입니다.')
                for value, cell in zip(row,source):
                    if row_index>=header and cell.data_type=='f' and value.value is None:
                        raise ValueError(f'{cell.coordinate}: 수식 계산 결과가 없습니다. Excel에서 계산 후 저장하세요.')
                    if row_index>=header and value.data_type=='e':
                        raise ValueError(f'{cell.coordinate}: 엑셀 수식 오류를 수정하세요.')
                matrix.append([cell.value for cell in row])
        finally:
            book.close()
            if formulas: formulas.close()
    else:
        import xlrd
        try: book=xlrd.open_workbook(file_contents=data,on_demand=True)
        except xlrd.XLRDError: raise ValueError('엑셀 파일을 읽지 못했습니다. 암호를 해제하고 다시 저장하세요.') from None
        try:
            if sheet is None: return {'sheets':book.sheet_names()}
            if sheet not in book.sheet_names(): raise ValueError('선택한 시트를 찾을 수 없습니다.')
            ws=book.sheet_by_name(sheet)
            if ws.nrows>20000 or ws.ncols>100: raise ValueError('시트 범위는 최대 20,000행·100열입니다.')
            matrix=[]
            for r in range(ws.nrows):
                values=[]
                for cell in ws.row(r):
                    if cell.ctype==xlrd.XL_CELL_ERROR and r>=header-1: raise ValueError(f'{r+1}행의 엑셀 오류를 수정하세요.')
                    value=cell.value
                    if cell.ctype==xlrd.XL_CELL_DATE: value=xlrd.xldate_as_datetime(value,book.datemode)
                    elif cell.ctype==xlrd.XL_CELL_BOOLEAN: value=bool(value)
                    values.append(value)
                matrix.append(values)
        finally: book.release_resources()
    return {'rows':convert(matrix,header),'sheet':sheet,'headerRow':header}
