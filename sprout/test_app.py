import os, unittest
from unittest.mock import Mock
os.environ['SPROUT_DB']=':memory:'
import server

class Preview(unittest.TestCase):
    def call(self,path,**data):
        app=object.__new__(server.App)
        app.path='/'+path
        app.reply=Mock()
        with server.db:
            app.action(data,getattr(self,'token',''))
        args,kwargs=app.reply.call_args
        self.token=kwargs.get('cookie',getattr(self,'token',''))
        return args

    def test_roles(self):
        for role in server.roles:
            data=self.call('demo',role=role)[0]
            self.assertEqual(data['role'],role)
            self.assertEqual('users' in data,role=='Admin')
            self.assertEqual('child' in data,role=='Guardian')
        self.call('logout')
        self.assertEqual(self.call('me')[1],401)

    def test_account(self):
        credentials=dict(alias='mocktree',password='fictional-test-only')
        with self.assertRaises(ValueError):
            self.call('signup',role='Admin',**credentials)
        self.call('signup',role='Worker',**credentials)
        self.call('save',avatar='🌵',skill='Raking',day='Saturday',role='Admin')
        old=self.token
        self.call('logout')
        self.assertIsNone(server.lookup(old))
        data=self.call('login',**credentials)[0]
        self.assertEqual(data['role'],'Worker')
        self.assertEqual(data['profile']['skill'],'Raking')
