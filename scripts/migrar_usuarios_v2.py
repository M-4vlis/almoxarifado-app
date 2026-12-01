"""Validate and migrate the new user spreadsheet. Live writes require --apply."""
import argparse
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook

PROJECT_ID = 'almoxarifado-inteligente-6881c'


def load_users(path):
    sheet = load_workbook(path, read_only=True, data_only=True).active
    rows = sheet.iter_rows(values_only=True)
    headers = next(rows)
    expected = ('MATRICULA', 'COLABORADOR', 'DESCRIÇÃO PERFIL PROFISSIOGRÁFICO', 'NÍVEL DE ACESSO')
    if headers != expected:
        raise ValueError(f'Cabeçalhos inesperados: {headers}')
    users = []
    for number, (registration, name, profession, level) in enumerate(rows, start=2):
        registration = str(registration or '').strip()
        name = str(name or '').strip()
        profession = str(profession or '').strip()
        level = str(level or '').strip().upper()
        if not registration.isdigit() or len(registration) != 5 or not name or not profession or level not in {'FULL', 'PADRÃO'}:
            raise ValueError(f'Linha {number}: dados obrigatórios ou nível inválidos')
        users.append(dict(matricula=registration, nome=name, descricaoPerfilProfissiografico=profession, nivelAcesso=level))
    if len(set(user['matricula'] for user in users)) != len(users):
        raise ValueError('Há matrículas duplicadas')
    if not users:
        raise ValueError('Planilha vazia')
    return users


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('spreadsheet', type=Path)
    parser.add_argument('--apply', action='store_true', help='Atualizar contas do projeto Firebase de produção')
    parser.add_argument('--retire-old', action='store_true', help='Desativar as contas fora da planilha após atualizar todas as novas contas')
    args = parser.parse_args()
    if args.retire_old and not args.apply:
        parser.error('--retire-old requer --apply')
    users = load_users(args.spreadsheet)
    counts = Counter(user['nivelAcesso'] for user in users)
    print(f'Planilha válida: {len(users)} matrículas, {counts["PADRÃO"]} PADRÃO e {counts["FULL"]} FULL')
    if not args.apply:
        print('Prévia concluída. Nenhuma conta foi alterada.')
        return
    import firebase_admin
    from firebase_admin import auth, firestore
    firebase_admin.initialize_app(options={'projectId': PROJECT_ID})
    db = firestore.client()
    active_ids = set()
    for user in users:
        email = f'{user["matricula"]}@almox.local'
        # Firebase Authentication requires at least six characters. The user enters only the five-digit registration.
        password = f'M{user["matricula"]}'
        try:
            account = auth.get_user_by_email(email)
            auth.update_user(account.uid, password=password, display_name=user['nome'], disabled=False)
        except auth.UserNotFoundError:
            account = auth.create_user(email=email, password=password, display_name=user['nome'])
        active_ids.add(account.uid)
        db.collection('usuarios').document(account.uid).set({
            'uid': account.uid, 'nome': user['nome'], 'matricula': user['matricula'],
            'emailLogin': email, 'descricaoPerfilProfissiografico': user['descricaoPerfilProfissiografico'],
            'nivelAcesso': user['nivelAcesso'], 'perfil': 'admin' if user['nivelAcesso'] == 'FULL' else 'usuario',
            'versaoAcesso': 2, 'ativo': True,
        }, merge=True)
        auth.revoke_refresh_tokens(account.uid)
    print(f'{len(users)} contas atualizadas.')
    if args.retire_old:
        retired = 0
        for page in auth.list_users().iterate_all():
            if page.uid in active_ids:
                continue
            db.collection('usuarios').document(page.uid).set({'ativo': False}, merge=True)
            auth.update_user(page.uid, disabled=True)
            auth.revoke_refresh_tokens(page.uid)
            retired += 1
        print(f'{retired} contas antigas desativadas.')


if __name__ == '__main__':
    main()
