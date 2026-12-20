import os,unittest,sqlite3,json
from datetime import datetime,timedelta
os.environ['SPROUT_DB']=':memory:'
import server,market

class Flow(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        server.db.backup(self.db)
        self.addCleanup(self.db.close)
    def job(self):
        return json.loads(self.db.execute('SELECT body FROM jobs WHERE id=1').fetchone()[0])
    def act(self,uid,op,**args):
        with self.db:
            return market.market(self.db,uid,dict({'op':op,'target':'','id':'1','version':str(self.job()['version'])},**args))
    def schedule(self):
        self.act(1,'accept')
        self.act(3,'allow')
        self.act(2,'message',text=market.messages[0])
        self.act(1,'offer',price='50',date=self.job()['date'])
        self.act(2,'agree')
        with self.assertRaises(ValueError):self.act(2,'pay')
        self.act(3,'agree')
        self.act(2,'pay')
        with self.assertRaises(ValueError):self.act(2,'pay')
    def test_payment(self):
        self.schedule()
        self.act(1,'start')
        self.act(1,'finish')
        with self.assertRaises(ValueError):self.act(1,'release')
        self.act(2,'release')
        with self.assertRaises(ValueError):self.act(2,'release')
        self.act(2,'review',stars='5',text=market.reviews[0])
        self.assertEqual(market.market(self.db,1)['member']['balance'],4500)
        self.act(3,'withdraw',target='1')
        with self.assertRaises(ValueError):self.act(3,'withdraw',target='1')
    def test_refund(self):
        self.schedule()
        self.act(2,'cancel')
        self.assertEqual(self.job()['state'],'Refunded')
        self.assertEqual(market.market(self.db,1)['member']['balance'],0)
    def test_dispute(self):
        self.schedule()
        self.act(1,'start')
        self.act(3,'block')
        with self.assertRaises(ValueError):self.act(2,'settle',amount='20')
        self.act(4,'settle',amount='20')
        self.assertEqual(market.market(self.db,1)['member']['balance'],1800)
        self.assertEqual(self.db.execute("SELECT amount FROM events WHERE kind='Refund'").fetchone()[0],3000)
    def test_matching(self):
        self.act(1,'decline')
        self.act(4,'rule',skill='Watering',enabled='On',age='15')
        with self.assertRaises(ValueError):self.act(2,'invite',target='1')
        self.act(2,'invite',target='-1')
        with self.assertRaises(ValueError):self.act(1,'accept')
        self.act(-1,'accept')
        self.assertFalse(market.market(self.db,1)['jobs'])
    def test_post(self):
        result=self.act(2,'post',skill='Watering',where='Front garden',minutes='30',tools='Provided',date=self.job()['date'],price='30')
        self.assertEqual(len(result['jobs'][0]['matches']),3)
        with self.assertRaises(ValueError):self.act(1,'accept',version='0')
    def test_reschedule(self):
        self.schedule()
        new=(datetime.fromisoformat(self.job()['date'])+timedelta(days=7)).isoformat(timespec='minutes')
        self.act(2,'offer',date=new,price='50')
        with self.assertRaises(ValueError):self.act(1,'start')
        self.act(1,'agree')
        self.act(3,'agree')
        self.assertEqual(self.job()['state'],'Scheduled')
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='Prepaid'").fetchone()[0],1)
    def test_membership(self):
        self.db.execute("INSERT INTO accounts VALUES(7,'fictional',NULL,'Worker',?,NULL)",(json.dumps(dict(name='River',skill='Watering',day='Saturday')),))
        self.assertFalse(self.act(7,'verify')['jobs'])
        self.act(4,'approve',target='7')
        self.act(1,'decline')
        self.assertFalse(market.market(self.db,7)['jobs'])
        self.act(3,'consent',target='7')
        self.assertTrue(market.market(self.db,7)['jobs'])
        self.act(4,'pause',target='7')
        self.assertFalse(market.market(self.db,7)['jobs'])
